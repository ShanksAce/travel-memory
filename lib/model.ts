import { z } from 'zod';
import { readTransport } from './transport.ts';
import { footprintIdentity, validLocation } from './footprints.ts';
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(s + 'T12:00:00Z'); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; }, '日期無效');
const required = z.string().trim().min(1, '請填寫必要欄位').max(160);
export const tripInput = z.object({ title: required, country: required, city: required, start_date: day, end_date: day, description: z.string().max(3000).default('') }).refine(x => x.end_date >= x.start_date, '回程日期不能早於出發日期').refine(x => (Date.parse(x.end_date) - Date.parse(x.start_date)) / 86400000 <= 365, '每趟旅行最多 366 天');
export const placeInput = z.object({ name: required, country: required, city: required, lat: z.number().finite().min(-85).max(85), lng: z.number().finite().min(-180).max(180), date: day });
export const stopRef = z.string().min(1).max(150).nullable().optional();
export const diaryInput = z.object({ stop_id:stopRef, date: day, mood: z.enum(['開心', '感動', '平靜', '疲憊', '驚喜']), title: required, body: z.string().trim().min(1).max(12000) });
export const transportModes = ['步行','開車','大眾運輸','計程車','單車','飛機','其他'] as const;
export const itineraryInput = z.object({ sort_order: z.number().int().min(0).max(1000000).nullable().optional(), date: day, time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/), category: z.enum(['景點', '交通', '住宿', '美食', '其他']), title: required, note: z.string().max(3000).default(''), lat: z.number().finite().min(-85).max(85).nullable().optional(), lng: z.number().finite().min(-180).max(180).nullable().optional(), transport_mode: z.enum(['', ...transportModes]).optional(), address: z.string().trim().max(500).optional(), transport_plan: z.string().max(26000).refine(v=>v===''||!!readTransport(v),'交通方案格式無效').optional(), transport_minutes: z.number().int().min(0).max(1440).nullable().optional(), cost: z.number().finite().min(0).max(10000000).default(0) });
export const taskInput = z.object({ title: required, done: z.number().int().min(0).max(1).default(0) });
export type Trip = {
    id: string;
    title: string;
    country: string;
    city: string;
    start_date: string;
    end_date: string;
    description: string;
    created_at: string;
};
export type Place = {
    id: string;
    // Empty for a standalone visit. Linked visits keep the original trip id.
    trip_id: string;
    name: string;
    country: string;
    city: string;
    lat: number;
    lng: number;
    date: string;
};
export type Diary = {
    stop_id?: string | null;
    id: string;
    trip_id: string;
    date: string;
    mood: string;
    title: string;
    body: string;
};
export type Itinerary = {
    sort_order?: number | null;
    id: string;
    trip_id: string;
    date: string;
    time: string;
    category: string;
    title: string;
    note: string;
    cost: number;
    lat?: number | null;
    lng?: number | null;
    transport_mode?: string;
    transport_minutes?: number | null;
    address?: string;
    transport_plan?: string;
};
export type Task = {
    id: string;
    trip_id: string;
    title: string;
    done: number;
};
export type Photo = {
    stop_id?: string | null;
    id: string;
    trip_id: string;
    filename: string;
    content_type: string;
    size: number;
    date: string;
    city: string;
    country?: string;
    region?: string;
    lat: number | null;
    lng: number | null;
    source: string;
    caption: string;
};
export type Data = {
    trips: Trip[];
    places: Place[];
    diaries: Diary[];
    itinerary: Itinerary[];
    tasks: Task[];
    photos: Photo[];
};
export const emptyData: Data = { trips: [], places: [], diaries: [], itinerary: [], tasks: [], photos: [] };
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
export function status(t: Trip, now = today()) { return now < t.start_date ? '即將出發' : now > t.end_date ? '回憶收藏' : '旅行中'; }
export function travelDays(trips: Trip[], now = today()) { const dates = new Set<string>(); for (const t of trips)
    for (let d = t.start_date; d <= t.end_date && d <= now; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10))
        dates.add(d); return dates.size; }
// Derived destinations are display-only. Existing journals and restored backups
// use the same path as new trips, without creating editable or syncable IDs.
export function worldOverview(data: Data, now = today()) {
    const visits: Place[] = [];
    const automatic: Place[] = [];
    const regions = new Set<string>();
    const byCity = new Map<string, Place>();
    const recorded = new Map<string, Set<string>>();
    const upcoming = new Set(data.trips.filter(t => t.start_date > now).map(t => t.id));
    function add(place: Place, manual: boolean) {
        const {region, key} = footprintIdentity(place.country, place.city);
        const tripCities = recorded.get(place.trip_id) ?? new Set<string>();
        if (!manual && tripCities.has(key)) return;
        tripCities.add(key);
        recorded.set(place.trip_id, tripCities);
        if (!manual) automatic.push(place);
        visits.push(place);
        regions.add(region);
        const prior = byCity.get(key);
        // Keep a saved pin ahead of a fallback center, then prefer the most recent visit.
        if (prior) {
            const pinned = validLocation(prior.lat, prior.lng);
            const candidate = validLocation(place.lat, place.lng);
            if (pinned && !candidate) return;
            if (pinned === candidate && prior.date >= place.date) return;
        }
        byCity.set(key, place);
    }
    for (const place of data.places) {
        if (place.date <= now && !upcoming.has(place.trip_id)) add(place, true);
    }
    for (const trip of data.trips) {
        if (upcoming.has(trip.id) || !trip.country.trim() || !trip.city.trim()) continue;
        add({
            id:'destination:'+trip.id, trip_id:trip.id, date:trip.start_date,
            country:trip.country, city:trip.city, name:trip.city, lat:0, lng:0,
        }, false);
    }
    const cities = [...byCity.values()];
    const summary = {
        countries:regions.size, cities:cities.length, trips:data.trips.length-upcoming.size,
        days:travelDays(data.trips,now), photos:data.photos.length,
    };
    return {summary, visits, cities, automatic};
}

export function stats(data: Data, now = today()) {
    return worldOverview(data,now).summary;
}

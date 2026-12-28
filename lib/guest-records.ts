import {
    day, diaryInput, itineraryInput, placeInput, stopRef, taskInput, tripInput,
    type Data, type Itinerary,
} from './model.ts';
import { legChanges } from './legs.ts';

const tables = {trip:'trips', place:'places', diary:'diaries', itinerary:'itinerary', task:'tasks', photo:'photos'} as const;
export type Entity = keyof typeof tables;
type RecordAction =
    | {action:'delete'; entity:Entity; id:string; trip_id?:string}
    | {action:'save'; entity:Entity; id?:string; trip_id:string; data:Record<string, unknown>};
export type TravelAction = RecordAction
    | {action:'seed'; data:{start:string; copyId:string; city?:string}}
    | {action:'reorder'; entity:'itinerary'; trip_id:string; data:{date:string; original:string[]; order:string[]}};

function updateLegs(data:Data, tripId:string, id:string, change:Partial<Itinerary> | null) {
    const stops = data.itinerary.filter(stop => stop.trip_id === tripId);
    const changes = legChanges(stops, id, change);
    for (const stop of stops) {
        const incoming = changes.get(stop.id);
        if (incoming) Object.assign(stop.id === id && change ? change : stop, incoming);
    }
}

// Mutate the isolated IndexedDB snapshot. The caller commits it only after validation.
export function applyGuestRecord(data:Data, files:Record<string,Blob>, input:RecordAction) {
    const tripId = input.entity === 'place' ? input.trip_id ?? '' : input.trip_id;
    const records = data[tables[input.entity]];
    if (!records) throw Error('操作無效。');
    const index = records.findIndex(row => row.id === input.id);
    const existing = records[index];
    if (input.id && (!existing || (input.entity !== 'trip' && 'trip_id' in existing && existing.trip_id !== tripId)))
        throw Error('找不到紀錄。');

    if (input.action === 'delete') {
        if (!existing) throw Error('找不到紀錄。');
        if (input.entity === 'trip') {
            const keep = (row:{trip_id:string}) => row.trip_id !== input.id;
            for (const photo of data.photos) if (!keep(photo)) delete files[photo.id];
            data.photos = data.photos.filter(keep);
            data.places = data.places.filter(keep);
            data.diaries = data.diaries.filter(keep);
            data.itinerary = data.itinerary.filter(keep);
            data.tasks = data.tasks.filter(keep);
        } else if (input.entity === 'itinerary') {
            const stop = data.itinerary[index];
            updateLegs(data, stop.trip_id, stop.id, null);
            for (const row of [...data.diaries, ...data.photos]) {
                if (row.stop_id === stop.id && row.trip_id === stop.trip_id) row.stop_id = null;
            }
        } else if (input.entity === 'photo') {
            delete files[input.id];
        }
        records.splice(index, 1);
        return {ok:true};
    }

    const id = input.id || crypto.randomUUID();
    if (input.entity === 'trip') {
        const values = tripInput.parse(input.data);
        const outside = [data.places, data.diaries, data.itinerary].some(rows =>
            rows.some(row => row.trip_id === id && (row.date < values.start_date || row.date > values.end_date)));
        if (outside) throw Error('旅行日期需包含已有的足跡、日記與行程。');
        if (existing) Object.assign(existing, values);
        else data.trips.push({id, created_at:new Date().toISOString(), ...values});
        return {ok:true, id};
    }

    // Only an explicit standalone place may bypass the trip's date range.
    if (input.entity === 'place' && tripId === '') {
        const values = placeInput.parse(input.data);
        if (existing) Object.assign(existing, values);
        else data.places.push({id, trip_id:'', ...values});
        return {ok:true, id};
    }
    const trip = data.trips.find(t => t.id === input.trip_id);
    if (!trip) throw Error('請先建立旅行。');
    function checkStop(stopId?:string|null) {
        if (stopId && !data.itinerary.some(stop => stop.id === stopId && stop.trip_id === input.trip_id))
            throw Error('找不到這筆紀錄。');
    }
    const base = {id, trip_id:trip.id};
    if (input.entity === 'photo') {
        // Photo edits must preserve the uploaded file and its original metadata.
        if (!existing) throw Error('找不到紀錄。');
        const fields = input.data;
        const stop_id = stopRef.parse(fields.stop_id || null);
        checkStop(stop_id);
        Object.assign(existing, {
            stop_id, date:day.parse(fields.date), city:String(fields.city ?? '').trim(),
            caption:String(fields.caption ?? ''), country:String(fields.country ?? '').slice(0,160),
            region:String(fields.region ?? '').slice(0,160),
        });
    } else if (input.entity === 'task') {
        const values = taskInput.parse(input.data);
        if (existing) Object.assign(existing, values);
        else data.tasks.push({...base, ...values});
    } else {
        const date = day.parse(input.data.date);
        if (date < trip.start_date || date > trip.end_date) throw Error('日期需在旅行範圍內。');
        if (input.entity === 'diary') {
            const values = diaryInput.parse(input.data);
            checkStop(values.stop_id);
            if (existing) Object.assign(existing, values);
            else data.diaries.push({...base, ...values});
        } else if (input.entity === 'place') {
            const values = placeInput.parse(input.data);
            if (existing) Object.assign(existing, values);
            else data.places.push({...base, ...values});
        } else {
            const values = itineraryInput.parse(input.data);
            delete values.sort_order;
            if (existing && data.itinerary[index].date !== date) values.sort_order = null;
            updateLegs(data, trip.id, id, values);
            if (existing) Object.assign(existing, values);
            else data.itinerary.push({...base, ...values});
        }
    }
    return {ok:true, id};
}

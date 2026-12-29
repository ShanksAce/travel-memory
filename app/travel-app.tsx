'use client';
import Link from 'next/link';
import Image from 'next/image';
import type { Entity, TravelAction } from '../lib/guest-records';
import { useLanguage } from './language-provider';
import { formatPhotoSource } from '../lib/language';
import { lazy, useMemo, useCallback, useState, useEffect, useRef, type FormEvent, type InputHTMLAttributes } from 'react';
import { ArrowDownWideNarrow, Compass, Plane, MapPin, Footprints, Camera, BookOpen, Plus, ArrowUpRight, ArrowLeft, CalendarDays, ChevronRight, Check, CheckCircle2, Trash2, Pencil, X, Download, Search, type LucideIcon, LoaderCircle, ListChecks, LogOut, Settings2, Upload, ArrowRight } from 'lucide-react';
import WorldMap from './world-map';
import WorldGlobe from './world-globe';
import TripReplay from './trip-replay';
import CityChips, { CityTripPicker } from './city-chips';
import CountryFootprints from './country-footprints';
import Avatar from './avatar';
import StopOrder from './stop-order';
import FeatureBoundary from './feature-boundary';
import TransportSheet, { PriorTransport } from './transport-sheet';
import { readTransport, formatRouteDistance } from '../lib/transport';
import { transportModes, type Itinerary, type Place, type Diary, type Task } from '../lib/model';
import { compareStops } from '../lib/legs';
import { timelineDays } from '../lib/timeline';
import {loadFailed, guestData, guestSnapshot, guestAction, guestUpload, importGuest, type GuestPhoto} from '../lib/guest';
import TravelTimeline from './travel-timeline';
import { photoNeedsReview } from '../lib/timeline';
import { type Data, type Trip, type Photo, emptyData, daysBetween, status, stats, worldOverview, today } from '../lib/model';
import { cities } from '../lib/cities';
import { cityKey, locatedFootprint, orderTrips, tripsByCity, type TripOrder } from '../lib/footprints';
import FootprintFields from './footprint-fields';
import { accountChanged, accountRequest } from '../lib/account-request';
import FootprintManager from './footprint-manager';
// Leave room for a consistently slow connection on the second read.
const firstReadMs = 6000;
const lastReadMs = 9000;
// Keep the sample catalog out of the initial journal read.
const TokyoPreview = lazy(() => import('./tokyo-preview'));
const StopSearch = lazy(() => import('./stop-search'));
const cover = 'https://upload.wikimedia.org/wikipedia/commons/d/dc/Skyscrapers_of_Shinjuku_2009_January_%28revised%29.jpg';
type View = 'world' | 'trips' | 'photos' | 'diaries';
type Draft = Partial<Trip & Diary & Itinerary & Task & Photo>;
type BrowserTool = {
    name: string;
    title: string;
    description: string;
    inputSchema: { type: 'object'; properties: Record<string, never>; additionalProperties: false };
    annotations: { readOnlyHint: boolean; untrustedContentHint?: boolean };
    execute(input: unknown): unknown;
};
type ToolDocument = Document & {
    modelContext?: { registerTool(tool: BrowserTool, options: { signal: AbortSignal }): Promise<void> | void };
};
const formTitles = {
    trip: { create: '建立旅行', edit: '編輯旅行' },
    place: { create: '新增足跡', edit: '編輯足跡' },
    diary: { create: '寫一篇日記', edit: '編輯日記' },
    itinerary: { create: '新增一站', edit: '編輯這一站' },
    task: { create: '新增準備項目', edit: '編輯準備項目' },
    photo: { create: '照片資訊', edit: '編輯照片資訊' },
} as const;
type Modal = {
    entity: Entity;
    record?: Draft | Place;
    tripId?: string;
    lat?: number;
    lng?: number;
} | null;
const moods: Record<string, string> = { '開心': '☀️', '感動': '💛', '平靜': '🍃', '疲憊': '🌙', '驚喜': '✨' };
const navs = [
    { id: 'world', name: '我的世界' },
    { id: 'trips', name: '我的旅行' },
    { id: 'photos', name: '旅行相簿' },
    { id: 'diaries', name: '心情日記' },
] as const;
async function request<T>(userId: string, url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, accountRequest(userId, init));
    if (!response.ok) {
        const body = await response.json<{ error?: string }>();
        throw Error(body.error || '操作失敗，請稍後重試。');
    }
    return response.json<T>();
}
export default function TravelApp({ user, initialPreview }: {
    initialPreview?: 'standard' | 'seoul-presentation';
    user: {
        userId: string;
        name: string;
        email: string;
    } | null;
}) {
    const { language, t: tr } = useLanguage();
    const [data, setData] = useState<Data>(emptyData), [view, setView] = useState<View>('world'), [selected, setSelected] = useState<string | null>(null), [detailTab, setDetailTab] = useState('plan'), [loading, setLoading] = useState(true), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [modal, setModal] = useState<Modal>(null), [search, setSearch] = useState(''), [filter, setFilter] = useState('全部'), [albumTrip, setAlbumTrip] = useState(''), [group, setGroup] = useState('date'), [photo, setPhoto] = useState<Photo | null>(null), [clock, setClock] = useState(today()), [uploadProgress, setUploadProgress] = useState('');
    const [footprints,setFootprints] = useState<{query:string; solo:boolean; city?:string}|null>(null);
    const [tripOrder,setTripOrder] = useState<TripOrder>('date');
    const [choiceCity,setChoiceCity] = useState<Place|null>(null);
    const cityTrips = useMemo(()=>tripsByCity(data.trips,data.places),[data.trips,data.places]);
    const choices = choiceCity && cityTrips.get(cityKey(choiceCity));
    const [guestCount, setGuestCount] = useState(0);
    const [startupError,setStartupError] = useState('');
    const reloadPath = initialPreview === 'seoul-presentation' ? '/demo/tokyo?presentation=seoul' :
        initialPreview ? '/demo/tokyo' : '/';
    const [previewMode, setPreviewMode] = useState(initialPreview);
    useEffect(()=>{
        if (!user) return;
        const controller=new AbortController();
        const timeout=window.setTimeout(()=>controller.abort(),lastReadMs);
        void guestSnapshot(controller.signal).then(({data})=>{
            if (!controller.signal.aborted) setGuestCount(data.trips.length + data.places.filter(p=>!p.trip_id).length);
        }).catch(()=>{}).finally(()=>window.clearTimeout(timeout));
        return ()=>{ controller.abort(); window.clearTimeout(timeout); };
    },[user]);
    const [reviewOnly, setReviewOnly] = useState(false);
    const [planDate, setPlanDate] = useState(''), [pinItem, setPinItem] = useState<Itinerary | null>(null), [focusedPlace, setFocusedPlace] = useState<string | null>(null);
    const [transportStop, setTransportStop] = useState<string | null>(null);
    const [worldView, setWorldView] = useState<'2d'|'3d'>('3d');
    const [replayOpen, setReplayOpen] = useState(false);
    const dailyMap = useRef<HTMLDivElement>(null);
    const photoStop = useRef<string | undefined>(undefined);
    const photoDay = useRef<string | undefined>(undefined);
    const [lookupRegion,setLookupRegion]=useState(false);
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), lightbox = useRef<HTMLDialogElement>(null), confirmDialog = useRef<HTMLDialogElement>(null), [pendingDelete, setPendingDelete] = useState<{
        entity: Entity;
        record: Data[keyof Data][number];
    } | null>(null);
    const trip = data.trips.find(t => t.id === selected);
    const {summary, visits, cities:datedVisits, automatic} = useMemo(() => worldOverview(data, clock), [data, clock]);
    const next = data.trips.filter(t => t.end_date >= clock).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
    const userId = user?.userId;
    const read = useCallback((signal?: AbortSignal) => userId
        ? request<Data>(userId, '/api/data', {signal})
        : guestData(signal), [userId]);
    const load = useCallback(async () => {
        try {
            setData(await read());
            setError('');
            return true;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '操作失敗，請稍後重試。');
            return false;
        }
    }, [read]);
    useEffect(() => {
        // Retry only the initial read. Never repeat an action or replace unread data with zeros.
        let controller: AbortController;
        let deadline: number;
        function start(retry: boolean) {
            controller = new AbortController();
            const {signal} = controller;
            deadline = window.setTimeout(() => {
                controller.abort();
                if (retry) start(false);
                else setStartupError(loadFailed);
            }, retry ? firstReadMs : lastReadMs);
            read(signal).then(snapshot => {
                if (signal.aborted) return;
                window.clearTimeout(deadline);
                setData(snapshot);
                setLoading(false);
            }, reason => {
                if (signal.aborted) return;
                window.clearTimeout(deadline);
                setStartupError(reason instanceof Error && reason.message === accountChanged
                    ? accountChanged : loadFailed);
            });
        }
        start(true);
        const clockTimer = setInterval(() => setClock(today()), 60000);
        return () => {
            controller.abort();
            window.clearTimeout(deadline);
            clearInterval(clockTimer);
        };
    }, [read]);
    useEffect(() => { if (message) {
        const t = setTimeout(() => setMessage(''), 4500);
        return () => clearTimeout(t);
    } }, [message]);
    useEffect(() => { if (modal)
        dialog.current?.showModal();
    else
        dialog.current?.close(); }, [modal]);
    useEffect(() => { if (photo)
        lightbox.current?.showModal();
    else
        lightbox.current?.close(); }, [photo]);
    useEffect(() => { if (pendingDelete)
        confirmDialog.current?.showModal();
    else
        confirmDialog.current?.close(); }, [pendingDelete]);
    const dataRef = useRef(data);
    useEffect(()=>{ dataRef.current = data; }, [data]);
    useEffect(() => { if (loading) return;
        const context = (document as ToolDocument).modelContext; if (!context?.registerTool)
        return; const controller = new AbortController(); const register = async () => { try {
        await context.registerTool({ name: 'list_travel_memories', title: '查看旅行手帳', description: 'Read the signed-in user’s saved trips and visit statistics. This does not modify records.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, untrustedContentHint: true }, execute(input: unknown) { if (input === null || typeof input !== 'object' || Object.keys(input).length)
                throw Error('Expected empty object'); return { trips: dataRef.current.trips, statistics: stats(dataRef.current) }; } }, { signal: controller.signal });
        await context.registerTool({ name: 'start_trip_creation', title: '開啟新增旅行', description: 'Open the visible new trip form. Does not save a trip.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: false }, execute(input: unknown) { if (input === null || typeof input !== 'object' || Object.keys(input).length)
                throw Error('Expected empty object'); if (!user)
                throw Error('Sign in required'); setModal({ entity: 'trip' }); return { opened: true }; } }, { signal: controller.signal });
    }
    catch (e) {
        console.info('Optional browser tool unavailable', e);
    } }; void register(); return () => controller.abort(); }, [user, loading]);
    function navigate(v: View) { setFootprints(null); setView(v); setSelected(null); setSearch(''); setFilter('全部'); window.scrollTo(0, 0); }
    function openTrip(id: string, tab: 'plan'|'photos'|'diaries' = 'plan') { setFootprints(null); setSelected(id); setDetailTab(tab); setPlanDate(''); setPinItem(null); setFocusedPlace(null); setView('trips'); setSearch(''); setError(''); window.scrollTo(0, 0); }
    function manageFootprints(query='', solo=false, city?:string) {
        setFootprints({query,solo,city});
        window.scrollTo(0,0);
    }
    function openVisit(place:Place) {
        const key=cityKey(place);
        const group=cityTrips.get(key);
        if (!group?.trips.length) manageFootprints(place.city,true,key);
        else if (group.trips.length===1 && !group.independent) openTrip(group.trips[0].id);
        else setChoiceCity(place);
    }
    function requireLogin() { return true; }
    function create(entity: Entity, tripId = entity==='place' ? '' : selected || data.trips[0]?.id, extra: Partial<NonNullable<Modal>> = {}) { if (!requireLogin())
        return; if (entity !== 'trip' && entity !== 'place' && !tripId) {
        setMessage(tr("先建立一趟旅行，再加入紀錄。"));
        setModal({ entity: 'trip' });
        return;
    } setError(''); setModal({ entity, tripId, ...extra }); }
    async function action(payload: TravelAction): Promise<{id?: string; ok: boolean}> {
        if (!user) return guestAction(payload);
        return request(user.userId, '/api/actions', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
        });
    }
    function closePreview() {
        setPreviewMode(undefined);
        if (initialPreview && window.location.pathname === '/demo/tokyo') {
            window.history.replaceState(window.history.state, '', '/');
        }
    }
    async function saveTokyo(data:{start:string;copyId:string}) {
        const result = await action({action:'seed',data});
        if (!result.id || !await load()) throw Error('行程已儲存，請重新載入。');
        closePreview();
        openTrip(result.id);
        setMessage(tr("示範旅行已加入，可以自由編輯或刪除。"));
    }
    async function save(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (!modal || busy)
            return;
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        const tripId = String(fields.trip_id ?? modal.tripId ?? '');
        delete fields.trip_id;
        const values: Record<string, FormDataEntryValue | number | null> = { ...fields };
        if (values.stop_id==='') values.stop_id=null;
        if (modal.entity === 'place') {
            const original = modal.record;
            values.name = original && 'name' in original && original.name && original.name !== original.city
                ? original.name : values.city;
            values.lat = Number(fields.lat);
            values.lng = Number(fields.lng);
        }
        if (modal.entity === 'itinerary') {
            values.cost = Number(values.cost || 0);
            for (const key of ['lat','lng','transport_minutes']) values[key] = values[key] === '' ? null : Number(values[key]);
            if ((values.lat === null) !== (values.lng === null)) { setError(tr("請一併填寫經度與緯度。")); return; }
        }
        if (modal.entity === 'task')
            values.done = modal.record && 'done' in modal.record ? modal.record.done ?? 0 : 0;
        setBusy(true);
        setError('');
        try {
            const result = await action({ action: 'save', entity: modal.entity, id: modal.record?.id, trip_id: tripId, data: values });
            await load();
            setModal(null);
            setMessage(tr("已儲存到你的行旅錄。"));
            if (modal.entity === 'trip' && result.id && !(footprints!==null && modal.record?.id))
                openTrip(result.id);
        }
        catch (e) {
            setError((e as Error).message);
        }
        finally {
            setBusy(false);
        }
    }
    async function remove() { if (!pendingDelete || busy)
        return; setBusy(true); setError(''); try {
        const { entity, record } = pendingDelete;
        await action({ action: 'delete', entity, id: record.id, trip_id: 'trip_id' in record ? record.trip_id : undefined });
        if (entity === 'trip' && selected === record.id)
            setSelected(null);
        setPhoto(null);
        setPendingDelete(null);
        await load();
        setMessage(tr("已刪除紀錄。"));
    }
    catch (e) {
        setError((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    async function toggleTask(task: Task) { if (busy)
        return; setBusy(true); try {
        await action({ action: 'save', entity: 'task', id: task.id, trip_id: task.trip_id, data: { title: task.title, done: task.done ? 0 : 1 } });
        await load();
    }
    catch (e) {
        setError((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    async function upload(files: FileList | null) { const selectedStop = photoStop.current; photoStop.current=undefined; const selectedDate = photoDay.current; photoDay.current = undefined; if (!files?.length)
        return; const target = trip?.id || albumTrip || data.trips[0]?.id; if (!target) {
        create('trip');
        return;
    } if (files.length > 20) {
        setError(tr("每次最多上傳 20 張照片。"));
        return;
    } setBusy(true); setError(''); let saved = 0; let unavailable = false; const failures: string[] = []; for (const file of Array.from(files)) {
        setUploadProgress(tr("正在整理照片（{current} / {total}）", { current: saved + failures.length + 1, total: files.length }));
        try {
            const form = new FormData();
            form.set('file', file);
            if(lookupRegion) form.set('lookup_region','1');
            form.set('trip_id', target);
            if(selectedStop) form.set('stop_id',selectedStop);
            const t = data.trips.find(x => x.id === target)!;
            form.set('date', selectedDate || t.start_date);
            if (selectedDate) form.set('use_selected_date', '1');
            form.set('city', t.city);
            if (user) await request(user.userId, '/api/photos', { method: 'POST', body: form }); else await guestUpload(form);
            saved++;
        }
        catch (e) {
            if (e instanceof Error && e.message === loadFailed) { unavailable = true; break; }
            failures.push(file.name + '：' + (e as Error).message);
        }
    } await load(); setBusy(false); setUploadProgress(''); if (fileInput.current)
        fileInput.current.value = '';
    if (unavailable) setError(loadFailed);
    else if (failures.length)
        setError(tr("已儲存 {count} 張照片。{error}", { count: saved, error: failures.map(value => tr(value)).join(" · ") }));
    else
        setMessage(tr("{count} 張照片已整理完成。", { count: saved })); }
    function uploadClick(date?: string,stopId?: string) { if (!requireLogin())
        return; if (!data.trips.length) {
        create('trip');
        return;
    } photoStop.current=stopId; photoDay.current = date; fileInput.current?.click(); }
    async function exportData() {
        setBusy(true);
        setError('');
        try {
            const {downloadFullBackup} = await import('../lib/backup-client').catch(()=>{ throw Error(loadFailed); });
            await downloadFullBackup({guest:true});
        }
        catch (e) { setError((e as Error).message); }
        finally {setBusy(false);}
    }
    const matchingTrips = useMemo(()=>orderTrips(data.trips.filter(t =>
        (t.title + t.country + t.city).toLowerCase().includes(search.toLowerCase()) &&
        (filter === '全部' || status(t, clock) === filter)
    ),tripOrder),[data.trips,search,filter,clock,tripOrder]);
    const tripPhotos = data.photos.filter(p => p.trip_id === (trip?.id || albumTrip) || (!trip && !albumTrip));
    const filteredPhotos = tripPhotos.filter(p => (!reviewOnly || photoNeedsReview(p, data.trips.find(t => t.id === p.trip_id))) && ((p.country || '') + (p.region || '') + p.city + p.caption + p.filename + p.date).toLowerCase().includes(search.toLowerCase()));
    const photoCity = (city: string) => city === "待確認地點" ? tr(city) : city;
    const photoGroups = Object.groupBy(filteredPhotos.sort((a, b) => b.date.localeCompare(a.date)), p => group === 'city' ? photoCity(p.city) : group === 'region' ? [p.country,p.region].filter(Boolean).join(' · ') || tr("地區未設定") : p.date);
    const visibleDiaries = data.diaries.filter(d => (!trip || d.trip_id === trip.id) && (d.title + d.body).includes(search)).sort((a, b) => b.date.localeCompare(a.date));
    const tripTasks = data.tasks.filter(t => t.trip_id === (trip?.id || next?.id));
    function photoGallery() { return <><div className="toolbar"><div className="segmented"><button className={group === 'date' ? 'on' : ''} onClick={() => setGroup('date')}>{tr("依日期")}</button><button className={group === 'city' ? 'on' : ''} onClick={() => setGroup('city')}>{tr("依城市")}</button><button className={group === 'region' ? 'on' : ''} onClick={() => setGroup('region')}>{tr("依地區")}</button></div>{!trip && <select aria-label={tr("選擇旅行")} value={albumTrip} onChange={e => setAlbumTrip(e.target.value)}><option value="">{tr("所有旅行")}</option>{data.trips.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}<button className={reviewOnly ? "button primary" : "button"} aria-pressed={reviewOnly} onClick={() => setReviewOnly(!reviewOnly)}>{tr("待確認照片")} · {tripPhotos.filter(p => photoNeedsReview(p, data.trips.find(t => t.id === p.trip_id))).length}</button>{!trip && !albumTrip && data.trips.length > 1 && <span className="helper">{tr("上傳到「{trip}」", { trip: data.trips[0].title })}</span>}<button className="button primary" disabled={busy} onClick={() => uploadClick()}><Upload size={16}/>{tr("上傳照片")}</button></div><label className="photo-lookup"><input type="checkbox" checked={lookupRegion} onChange={e=>setLookupRegion(e.target.checked)}/> {tr("自動辨識國家與地區")}</label><p className="helper">{tr("支援 JPEG、PNG、WebP，每張上限 12 MB。")}</p>{Object.entries(photoGroups).map(([label, items]) => <section key={label}><div className="section-heading"><h3>{label}</h3><span className="muted">{tr("{count} 張照片", { count: items?.length ?? 0 })}</span></div><div className="photo-grid">{items?.map(p => <button key={p.id} className="photo-card" onClick={() => setPhoto(p)}><Image unoptimized width={320} height={210} src={(p as GuestPhoto).local_url || '/api/photos/' + p.id} alt={p.caption || p.filename} loading="lazy"/><div className="photo-caption"><span>{p.caption || photoCity(p.city)}</span><small>{p.caption ? photoCity(p.city) + " · " : ""}{p.date}</small></div></button>)}</div></section>)}{!filteredPhotos.length && (search || reviewOnly
            ? <p className="empty-state">{tr(search ? "沒有符合的照片，換個關鍵字試試。" : "目前沒有待確認的照片。")}</p>
            : <Empty icon={Camera} title={tr("哪張照片，讓你一眼就回到那天？")} text={tr("選一趟旅行，放上照片。相簿會依日期和城市替你整理。")} action={tr("上傳第一張照片")} onClick={() => uploadClick()}/>)}</>; }
    const planDays = trip ? timelineDays(data, trip).filter(day => !day.outside) : [];
    const stopPhotos=memoriesByStop(data.photos,trip?.id);
    const stopDiaries=memoriesByStop(data.diaries,trip?.id);
    const activeDay = planDays.find(day => day.date === planDate) || planDays.find(day => day.date === clock) || planDays[0];
    const route = activeDay?.itinerary.map((item): Place | null => {
        const point = item.lat != null && item.lng != null ? {lat:item.lat,lng:item.lng} : null;
        return trip && point ? { id:item.id, trip_id:trip.id, date:item.date, name:item.title, country:trip.country, city:trip.city, lat:point.lat, lng:point.lng } : null;
    }) || [];
    const transportIndex = activeDay?.itinerary.findIndex(item=>item.id===transportStop) ?? -1;
    const fromStop = route[transportIndex-1], toStop = route[transportIndex];
    const selectedTransportStop = activeDay?.itinerary[transportIndex];
    const destination = automatic.find(p => p.trip_id === selected);
    const routePoints = route.filter((point): point is Place => point !== null);
    const numbers = Object.fromEntries(route.flatMap((point,i) => point ? [[point.id,i+1]] : []));
    function diaryList() { return <><div className="toolbar"><p>{tr("有些風景，值得用文字再走一次。")}</p><button className="button primary" onClick={() => create('diary')}><Plus size={16}/>{tr("寫一篇日記")}</button></div><div className="diary-grid">{visibleDiaries.map(d => <article className="diary-card" key={d.id}><div className="diary-meta"><span>{moods[d.mood]} {tr(d.mood)}</span><time>{d.date}</time></div><h3>{d.title}</h3><p className="diary-body">{d.body}</p><footer><button className="text-button" onClick={() => openTrip(d.trip_id)}><MapPin size={14}/>{data.trips.find(t => t.id === d.trip_id)?.title}</button><Actions onEdit={() => create('diary', d.trip_id, { record: d })} onDelete={() => setPendingDelete({ entity: 'diary', record: d })}/></footer></article>)}</div>{!visibleDiaries.length && (search
            ? <p className="empty-state">{tr("沒有符合的日記，換個關鍵字試試。")}</p>
            : <Empty icon={BookOpen} title={tr("今天，最想留住哪一刻？")} text={tr("也許是巷口的麵包香，或是有人替你指路時的笑容。")} action={tr("開始寫日記")} onClick={() => create('diary')}/>)}</>; }
    function tripCards(items: Trip[], showCreate = true) {
        return <div className={showCreate ? "trip-grid" : "trip-grid recent-trip-grid"}>
            {items.map(t => {
                const picture = data.photos.find(p => p.trip_id === t.id);
                const tripStatus = status(t, clock);
                return <button className="trip-card" key={t.id} onClick={() => openTrip(t.id)}>
                    <div className="trip-cover">
                        {picture ? <Image unoptimized fill src={(picture as GuestPhoto).local_url || '/api/photos/' + picture.id} alt="" loading="lazy"/>
                            : t.city === '東京' ? <Image unoptimized width={640} height={360} src={cover} alt={tr("東京新宿天際線與富士山")} loading="lazy" referrerPolicy="no-referrer"/>
                            : <div className="destination-type" aria-hidden="true"><span>{t.country}</span><strong>{t.city}</strong><Compass size={124} strokeWidth={.6}/></div>}
                    </div>
                    <div className="trip-info">
                        <span className={tripStatus === '即將出發' ? 'status future' : 'status'}>{tr(tripStatus)}</span>
                        <div><h3>{t.title}</h3><ArrowUpRight size={19} aria-hidden="true"/></div>
                        <p><MapPin size={15} aria-hidden="true"/>{t.country}・{t.city}</p>
                        <footer><span>{t.start_date.replaceAll('-', '.')} — {t.end_date.slice(5).replace('-', '.')}</span><span>{tr("{count} 天", { count: daysBetween(t.start_date, t.end_date) + 1 })}</span></footer>
                    </div>
                </button>;
            })}
            {showCreate && <button className="new-trip-card" onClick={() => create('trip')}>
                <span><Plus size={23} aria-hidden="true"/></span><h3>{tr("建立旅行")}</h3>
            </button>}
        </div>;
    }

    const isWorld = view === 'world' && !trip && !footprints;
    const isTripList = view === 'trips' && !trip && !footprints;
    const mapPlaces = useMemo(() => datedVisits.map(locatedFootprint).filter((p): p is Place => p !== null), [datedVisits]);

    return <div className="shell">
        <header className="site-header">
            <div className="content-frame site-nav">
                <Link className="site-brand" href="/" prefetch={false} onClick={() => navigate("world")} aria-label={tr("行旅錄首頁")}><Compass size={21} strokeWidth={1.8} aria-hidden="true"/>{tr("行旅錄")}</Link>
                <nav className="site-links" aria-label={tr("主要導覽")}>
                    {navs.map(n => <button type="button" key={n.id} aria-current={view === n.id ? 'page' : undefined} onClick={() => navigate(n.id)}>{tr(n.name)}</button>)}
                </nav>
                <div className="site-actions">
                    {user ? <>
                        <a className="account-profile" href="/settings" aria-label={tr("開啟設定")}><Avatar name={user.name}/><span>{user.name}</span></a>
                        <a className="icon-button" href="/signout-with-chatgpt?return_to=/" target="_top" aria-label={tr("登出")} title={tr("登出")}><LogOut size={17}/></a>
                    </> : <>
                        <a className="icon-button" href="/settings" aria-label={tr("設定")} title={tr("設定")}><Settings2 size={17}/></a>
                        <a className="button" href="/signin-with-chatgpt?return_to=/" target="_top">{tr("登入")}</a>
                    </>}
                    <button className="button primary" disabled={loading} onClick={() => create('trip')}><Plus size={15} aria-hidden="true"/>{tr("建立旅行")}</button>
                </div>
            </div>
        </header>
        <main className={isWorld ? 'main world-main' : 'main content-frame'}>
            {user && !loading && guestCount > 0 && <div className="guest-banner">
                <span>{tr("此瀏覽器有 {count} 筆訪客紀錄。", { count: guestCount })}</span>
                <button className="text-button" disabled={busy} onClick={async () => {
                    setBusy(true);
                    setError('');
                    try {
                        const count = await importGuest(user.email, user.userId, title => window.confirm(tr('「{title}」的帳號版本已變更或無法核對。要保留原有內容，並將訪客紀錄另存為副本嗎？取消後可稍後重試。', { title })));
                        setGuestCount(0);
                        await load();
                        setMessage(tr("已匯入 {count} 筆訪客紀錄。", { count }));
                    } catch (e) {
                        setError((e as Error).message);
                    } finally {
                        setBusy(false);
                    }
                }}>{tr("匯入我的帳號")}</button>
            </div>}
            {!user && <div className="guest-banner">
                <span><strong>{tr("訪客模式")}</strong> {tr("· 紀錄僅儲存在此瀏覽器。")}</span>
                <button className="text-button" disabled={busy || loading} onClick={() => void exportData()}>{tr("匯出備份")}</button>
            </div>}
            {error && !modal && !pendingDelete && <div className="error-banner" role="alert">{tr(error)}<button onClick={() => error===accountChanged || error===loadFailed ? window.location.reload() : void load()}>{tr("重新載入")}</button></div>}
            {startupError ? <div className="error-banner" role="alert">
                {tr(startupError)} <a href={reloadPath}>{tr("重新載入")}</a>
            </div> : loading ? <div className="loading">
                <div role="status"><LoaderCircle className="spin"/>{tr("正在打開你的行旅錄…")}</div>
                <a href={reloadPath}>{tr("重新載入")}</a>
            </div> : <>
                {!isWorld && !trip && !footprints && <header className="page-heading">
                    <h1>{tr(navs.find(item => item.id === view)?.name ?? "")}</h1>
                    {isTripList && <button type="button" className="button trip-footprints-link" onClick={()=>manageFootprints()}>
                        <Footprints size={17} aria-hidden/>{tr('旅行足跡')}
                    </button>}
                </header>}
                {footprints && <FootprintManager data={data} automatic={automatic} today={clock}
                        initialQuery={footprints.query} initialSolo={footprints.solo} initialCityKey={footprints.city}
                        backLabel={view==='trips' ? tr('返回我的旅行') : tr('返回我的世界')}
                        back={()=>{setFootprints(null);window.scrollTo(0,0);}} openTrip={openTrip}
                        add={trip=>create('place',trip?.id ?? '')}
                        edit={place=>create('place',place.trip_id,{record:place})}
                        remove={place=>setPendingDelete({entity:'place',record:place})}
                        editTrip={trip=>create('trip',trip.id,{record:trip})}/>}
                {isWorld && <>
                    <section className="content-frame world-hero" aria-labelledby="world-title">
                        <header className="hero-copy">
                            <p className="hero-kicker">{tr("我的世界足跡")}</p>
                            <h1 id="world-title">{tr("世界很大，慢慢收藏。")}</h1>
                            <p>{tr("回望走過的路，想想下一站。")}</p>
                        </header>
                        <div className="segmented world-map-switch" role="group" aria-label={tr("世界地圖顯示方式")}>
                            <button type="button" aria-pressed={worldView === '2d'} className={worldView === '2d' ? 'on' : ''} onClick={() => setWorldView('2d')}>2D</button>
                            <button type="button" aria-pressed={worldView === '3d'} className={worldView === '3d' ? 'on' : ''} onClick={() => setWorldView('3d')}>3D</button>
                        </div>
                        <div className={'world-visual world-visual-' + worldView}>
                            {worldView === '3d' ? <WorldGlobe places={mapPlaces} onSelect={openVisit} presentation="gallery"/>
                                : <WorldMap places={mapPlaces} onSelectPlace={openVisit} scrollWheelZoom/>}
                        </div>
                        {datedVisits.length > 0 && <CityChips visits={visits} openVisit={openVisit}/>}
                        <dl className="world-stats" aria-label={tr("旅行統計")}>
                            {[
                                { value: summary.countries, label: tr("到訪國家／地區") },
                                { value: summary.cities, label: tr("到訪城市") },
                                { value: summary.trips, label: tr("旅行趟數") },
                                { value: summary.days, label: tr("旅行天數") },
                                { value: summary.photos, label: tr("旅行照片") },
                            ].map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
                        </dl>
                    </section>

                    <section className="world-highlights" aria-labelledby="highlights-title">
                        <div className="content-frame highlights-content">
                            {next && <div className="next-travel">
                                <Plane size={21} strokeWidth={1.8} aria-hidden="true"/>
                                <div>
                                    <span>{status(next, clock) === '旅行中' ? tr("旅行中") : tr("下一趟旅行")}</span>
                                    <strong>{next.title}</strong>
                                </div>
                                <p>{next.city} · {tr("{date} 出發", { date: next.start_date.replaceAll('-', '.') })} {next.start_date > clock && tr("· 還有 {count} 天", { count: daysBetween(clock, next.start_date) })}
                                </p>
                                <button className="button" onClick={() => openTrip(next.id)}>{tr("繼續規劃")} <ArrowRight size={15}/></button>
                            </div>}
                            <div className="section-heading">
                                <h2 id="highlights-title">{tr("我的旅行手帳")}</h2>
                                {data.trips.length > 0 && <button className="text-button" onClick={() => navigate('trips')}>{tr("全部旅行")} <ChevronRight size={16}/></button>}
                            </div>
                            {data.trips.length > 0 ? tripCards(data.trips.slice(0, 2), false) : <article className="first-story">
                                <Image unoptimized width={640} height={360} src={cover} alt={tr("東京新宿天際線與富士山")} loading="lazy" referrerPolicy="no-referrer"/>
                                <div>
                                    <h3>{tr("第一頁，想寫下哪趟旅行？")}</h3>
                                    <p>{tr("讓行程、足跡、照片和日記，陪你把這趟旅程說完整。")}</p>
                                    <div className="row">
                                        <button className="button primary" onClick={() => create('trip')}>{tr("建立第一趟旅行")}</button>
                                        <button className="text-button" onClick={()=>setPreviewMode('standard')} disabled={busy}>{tr("探索旅行範本")} <ChevronRight size={16}/></button>
                                    </div>
                                </div>
                            </article>}
                        </div>
                    </section>
                    {choiceCity && choices && <CityTripPicker city={choiceCity} group={choices} today={clock}
                        close={()=>setChoiceCity(null)}
                        openTrip={id=>{ setChoiceCity(null); openTrip(id); }}
                        independent={()=>{ setChoiceCity(null); manageFootprints(choiceCity.city,true,cityKey(choiceCity)); }}/>}
                    <CountryFootprints data={data} places={visits} openTrip={openTrip} manage={country=>manageFootprints(country,true)}/>
                </>}
        {isTripList && <>
            <div className="toolbar trip-list-toolbar">
                <div className="segmented">{["全部", "即將出發", "旅行中", "回憶收藏"].map(f =>
                    <button className={filter === f ? 'on' : ''} aria-pressed={filter===f} key={f} onClick={() => setFilter(f)}>{tr(f)}</button>)}
                </div>
                <div className="trip-list-tools">
                    <label className="trip-sort">
                        <ArrowDownWideNarrow size={16} aria-hidden/>
                        <select aria-label={tr("旅行排序")} value={tripOrder}
                            onChange={e=>setTripOrder(e.target.value==='region'?'region':'date')}>
                            <option value="date">{tr("依日期")}</option>
                            <option value="region">{tr("依地區")}</option>
                        </select>
                    </label>
                    <SearchBox value={search} set={setSearch} placeholder={tr("搜尋旅行、城市…")}/>
                </div>
            </div>
            {!matchingTrips.length && (search || filter !== "全部") &&
                <p className="muted" role="status">{tr("沒有符合的旅行，試試其他關鍵字或篩選條件。")}</p>}
            {tripCards(matchingTrips)}
            <button className="text-button demo-button" disabled={busy} onClick={()=>setPreviewMode('standard')}>{tr("探索旅行範本")}</button>
        </>}
        {view === 'photos' && !trip && <><SearchBox value={search} set={setSearch} placeholder={tr("搜尋城市、日期、照片說明…")}/>{photoGallery()}</>}
        {view === 'diaries' && !trip && <><SearchBox value={search} set={setSearch} placeholder={tr("搜尋日記內容…")}/>{diaryList()}</>}
            {trip && <><div className="detail-heading"><button className="text-button" onClick={() => navigate('trips')}><ArrowLeft size={16}/>{tr("返回所有旅行")}</button><div className="detail-title"><div><span className="pill">{tr(status(trip, clock))}</span><h1>{trip.title}</h1><p><MapPin size={16}/>{trip.country} · {trip.city}<span>／</span>{trip.start_date} — {trip.end_date}<span>／</span>{tr("{count} 天", { count: daysBetween(trip.start_date, trip.end_date) + 1 })}</p></div><div className="row"><button className="button" onClick={()=>setReplayOpen(true)}>{tr("重溫旅程")}</button><Actions onEdit={() => create('trip', trip.id, { record: trip })} onDelete={() => setPendingDelete({ entity: 'trip', record: trip })}/></div></div>{trip.description && <p className="trip-description">{trip.description}</p>}</div><div className="detail-tabs">{([['timeline', tr("旅行時間軸"), CalendarDays], ['plan', tr("每日行程"), ListChecks], ['photos', tr("旅行相簿"), Camera], ['diaries', tr("心情日記"), BookOpen]] as const).map(([id, label, Icon]) => <button key={id} className={detailTab === id ? 'active' : ''} onClick={() => { setDetailTab(id); setSearch(''); }}><Icon size={18}/>{label}</button>)}</div>
            {detailTab === 'timeline' && <TravelTimeline data={destination ? {...data, places:[...data.places, destination]} : data} trip={trip} onPhoto={setPhoto} onAddDiary={date => create('diary', trip.id, { record: { date } })}/>}
            {detailTab === 'plan' && activeDay && <div className="planner-layout route-planner"><section className="daily-plan">
                <div className="section-heading"><h2>{tr("每日行程")}</h2><button className="button primary" onClick={() => create('itinerary', trip.id, { record: { date: activeDay.date } })}><Plus size={16}/>{tr("新增一站")}</button></div>
                <div className="row daily-controls">
                <label className="field daily-date">{tr("查看哪一天")}<select value={activeDay.date} onChange={e => { setPlanDate(e.target.value); setPinItem(null); setFocusedPlace(null); }}>{planDays.map((day, i) => <option key={day.date} value={day.date}>{tr("第 {day} 天", { day: i + 1 })} · {day.date}{day.date===clock?tr("（今天）"):''}</option>)}</select></label>
                <StopOrder key={trip.id+activeDay.date} stops={activeDay.itinerary} disabled={busy} reload={load}
                    save={async(original,order)=>{
                        await action({action:'reorder',entity:'itinerary',trip_id:trip.id,data:{date:activeDay.date,original,order}});
                        setPinItem(null);
                        setTransportStop(null);
                        if(await load()) setMessage(tr('行程順序已儲存。'));
                    }}/>
                </div>
                <div className="route-workspace">
                <div className="panel route-map-panel" ref={dailyMap}><div className="route-map-heading"><h3>{tr("當日路線地圖")}</h3><span className="pill">{tr("地圖上有 {count} 站", { count: routePoints.length })}</span></div><WorldMap key={activeDay.date} places={routePoints} route={route} numbers={numbers} activeLeg={fromStop&&toStop?[fromStop,toStop]:undefined} fit onSelectPlace={point => {
                    setFocusedPlace(point.id); setPinItem(null);
                    document.getElementById('route-stop-'+point.id)?.scrollIntoView({block:'nearest'});
                }} focus={routePoints.find(p => p.id === focusedPlace)} onPick={(lat,lng) => { create('itinerary', trip.id, {lat,lng,record:{...pinItem,date:activeDay.date,lat,lng}}); setPinItem(null); }}/>
                <p className="helper" aria-live="polite">{pinItem ? tr("在地圖上點選「{stop}」的位置。", { stop: pinItem.title }) : tr("點地圖新增站點，虛線表示順序。")}</p></div>
                <section className="day-card route-stop-list" aria-label={tr("當日站點")}>{activeDay.itinerary.map((item,index) => {
                    const place = route[index], previous = route[index-1];
                    const saved = readTransport(item.transport_plan);
                    const photos=stopPhotos.get(item.id) ?? [];
                    const entries=stopDiaries.get(item.id) ?? [];
                    return <div key={item.id}>{index > 0 && <div className="route-leg-links">
                        <button className="route-leg text-button" onClick={() => {
                            if (previous && place) setTransportStop(item.id);
                            else create('itinerary', trip.id, { record: item });
                        }}>
                            ↓ {saved?.review ? tr("交通待重新確認") : <>
                                {tr(item.transport_mode || "選擇交通方案")}
                                {item.transport_minutes != null ? ' · ' + tr("{count} 分鐘", { count: item.transport_minutes }) : " " + tr("· 時間未填")}
                            </>} ›
                        </button>
                        {saved && !saved.review && <small>
                            {tr(saved.option.label)}
                            {saved.option.distanceMeters != null ? ' · ' + formatRouteDistance(saved.option.distanceMeters, language) : ''}
                            {saved.source === 'demo' ? tr("（示範）") : ''}
                        </small>}
                    </div>}<div id={'route-stop-'+item.id} className={'plan-row'+(focusedPlace===item.id?' route-stop-active':'')}><time>{item.time || tr("彈性")}</time><div><span className="category">{tr(item.category)}</span><h3><span className="route-stop-number">{index+1}</span> {item.title}</h3>{item.address && <p className="helper">{item.address}</p>}{item.note && <p>{item.note}</p>}{item.cost > 0 && <small>{tr("預估 NT${amount}", { amount: item.cost.toLocaleString(language) })}</small>}
                        <div className="row daily-actions"><button className="text-button" onClick={() => create('diary', trip.id, {record:{date:item.date,title:item.title,stop_id:item.id}})}>{tr("記下這一站")}</button><button className="text-button" disabled={busy} onClick={() => uploadClick(item.date,item.id)}>{tr("加照片")}</button><button className="text-button" onClick={() => { if (place) { setFocusedPlace(place.id); setPinItem(null); } else setPinItem(item); dailyMap.current?.scrollIntoView({block:'nearest'}); }}>{place ? tr("地圖定位") : tr("在地圖標記")}</button></div>
                        {(photos.length>0 || entries.length>0) && <details className="stop-memories">
                            <summary>{tr("這一站的回憶")} · {photos.length+entries.length}</summary>
                            {entries.map(d=><article key={d.id}><strong>{d.title}</strong><p className="diary-body">{d.body}</p></article>)}
                            {photos.map(p=><button type="button" key={p.id} onClick={()=>setPhoto(p)}>
                                <MemoryPhoto photo={p}/>
                            </button>)}
                        </details>}
                    </div><Actions onEdit={() => create('itinerary', trip.id, {record:item})} onDelete={() => setPendingDelete({entity:'itinerary',record:item})}/></div></div>;
                })}{<button className="blank-day" onClick={() => create('itinerary', trip.id, {record:{date:activeDay.date}})}>{tr("＋ 新增一站")}</button>}</section></div>
                <section className="panel daily-memories"><h3>{tr("這天的回憶")}</h3>{activeDay.diaries.map(d => <div className="memory-diary" key={d.id}><strong>{d.title}</strong><p>{d.body}</p></div>)}
                {activeDay.photos.length > 0 && <div className="photo-grid">{activeDay.photos.map(p => <button key={p.id} className="photo-card" onClick={() => setPhoto(p)}><MemoryPhoto photo={p}/></button>)}</div>}
                {!activeDay.diaries.length && !activeDay.photos.length && <p>{tr("這天還沒有紀錄。")}</p>}</section>
            </section><aside><section className="panel prep-card"><h2><ListChecks size={19}/>{tr("出發準備")}</h2><div className="prep-number">{tripTasks.length ? Math.round(tripTasks.filter(t => t.done).length / tripTasks.length * 100) : 0}<span>%</span></div><progress max={tripTasks.length || 1} value={tripTasks.filter(t => t.done).length}/><p>{tr("已完成 {done} / {total} 項", { done: tripTasks.filter(t => t.done).length, total: tripTasks.length })}</p>{tripTasks.map(t => <div className="task-row" key={t.id}><button className={t.done ? 'task checked' : 'task'} disabled={busy} onClick={() => toggleTask(t)}><span className="checkbox">{!!t.done && <Check size={13}/>}</span>{t.title}</button><button className="icon-button" aria-label={tr("刪除準備項目「{task}」", { task: t.title })} onClick={() => setPendingDelete({ entity: 'task', record: t })}><X size={14}/></button></div>)}<button className="text-button" onClick={() => create('task')}><Plus size={16}/>{tr("新增準備項目")}</button></section><section className="budget-card"><span>{tr("旅行預算")}</span><strong>NT$ {data.itinerary.filter(p => p.trip_id === trip.id).reduce((n, p) => n + p.cost, 0).toLocaleString(language)}</strong><p>{tr("加總各站的預估花費，以新台幣計算。")}</p></section></aside></div>}
            {detailTab === 'photos' && photoGallery()}{detailTab === 'diaries' && diaryList()}</>}
        </>}
    <footer className="app-footer"><span>{tr("行旅錄 · 記所行，藏所感")}</span><a href="https://commons.wikimedia.org/wiki/File:Skyscrapers_of_Shinjuku_2009_January_(revised).jpg" target="_blank" rel="noreferrer">{tr("東京照片：Morio / Wikimedia Commons · CC BY-SA 3.0（版面裁切）")}</a></footer></main>
    {trip && fromStop && toStop && selectedTransportStop && <TransportSheet key={selectedTransportStop.id} from={fromStop} to={toStop} stop={selectedTransportStop} demo={trip.id.startsWith('tokyo-') || trip.id === 'demo-tokyo-route-2026'} canQuery={!!user} onClose={()=>setTransportStop(null)} onSave={async(mode,plan)=>{
        await action({action:'save',entity:'itinerary',id:selectedTransportStop.id,trip_id:trip.id,data:{...selectedTransportStop,transport_mode:mode,transport_minutes:plan.option.minutes,transport_plan:JSON.stringify(plan)}});
        setTransportStop(null); await load(); setMessage(tr("已儲存站間交通。"));
    }}/>}
    {trip && replayOpen && <TripReplay key={trip.id} trip={trip} data={data} onClose={()=>setReplayOpen(false)} onOpenDay={(date,stopId)=>{
        setReplayOpen(false);setPlanDate(date);setPinItem(null);setFocusedPlace(stopId || null);setDetailTab('plan');
        if(stopId) requestAnimationFrame(()=>document.getElementById('route-stop-'+stopId)?.scrollIntoView({block:'nearest'}));
    }}/>}
    {previewMode && !loading && <FeatureBoundary onDismiss={closePreview}>
        <TokyoPreview seoulPresentation={previewMode === 'seoul-presentation'} onClose={closePreview} onSave={saveTokyo}/>
    </FeatureBoundary>}
    <input type="file" hidden multiple accept="image/jpeg,image/png,image/webp" ref={fileInput} onChange={e => void upload(e.target.files)}/>
    {(message || uploadProgress) && <div className="toast" role="status">{busy ? <LoaderCircle className="spin" size={18}/> : <CheckCircle2 size={18}/>} {uploadProgress || message}</div>}
    <dialog ref={dialog} className="form-dialog" onCancel={e => { if (busy)
        e.preventDefault();
    else
        setModal(null); }}>{modal && <><div className="dialog-header"><div><h2>{tr(formTitles[modal.entity][modal.record?.id ? "edit" : "create"])}</h2></div><button className="icon-button" aria-label={tr("關閉")} disabled={busy} onClick={() => setModal(null)}><X /></button></div><FeatureBoundary><form key={modal.entity + (modal.record?.id || 'new') + String(modal.lat)} onSubmit={save}><Fields modal={modal} trips={data.trips} stops={data.itinerary}/>{error && <div className="form-error" role="alert">{tr(error)}</div>}<div className="dialog-footer"><button type="button" className="button" disabled={busy} onClick={() => setModal(null)}>{tr("取消")}</button><button className="button primary" disabled={busy}>{busy ? <LoaderCircle size={17} className="spin"/> : <Check size={17}/>}{tr(modal.entity === "trip" ? "儲存旅行" : "儲存紀錄")}</button></div></form></FeatureBoundary></>}</dialog>
    <dialog ref={confirmDialog} className="form-dialog small-dialog" onCancel={() => { if (!busy)
        setPendingDelete(null); }}>{pendingDelete && <><h2>{tr(pendingDelete.entity === "trip" ? "確定刪除這趟旅行？" : "確定刪除這筆紀錄？")}</h2><p className="confirm-text">{pendingDelete.entity === 'trip' ? tr("這趟旅行的照片、日記、行程和足跡都會一起刪除。") : tr("刪除後無法復原。")}</p>{error && <div className="form-error">{tr(error)}</div>}<div className="dialog-footer"><button className="button" disabled={busy} onClick={() => setPendingDelete(null)}>{tr("保留")}</button><button className="button danger" disabled={busy} onClick={remove}>{busy ? tr("刪除中…") : tr("確定刪除")}</button></div></>}</dialog>
    <dialog ref={lightbox} className="photo-dialog" onCancel={() => setPhoto(null)}>{photo && <><button className="photo-close icon-button" aria-label={tr("關閉照片")} onClick={() => setPhoto(null)}><X /></button><Image unoptimized width={960} height={640} loading="eager" className="lightbox-img" src={(photo as GuestPhoto).local_url || '/api/photos/' + photo.id} alt={photo.caption || photo.filename}/><div className="photo-detail"><h3>{photo.caption || photo.filename}</h3><p>{photo.date} · {photoCity(photo.city)}</p><p className="helper">{formatPhotoSource(language, photo.source)}</p>{photo.lat !== null && photo.lng !== null && <p className="helper">GPS：{photo.lat.toFixed(5)}, {photo.lng.toFixed(5)}</p>}<div className="row"><a className="button" href={(photo as GuestPhoto).local_url || '/api/photos/' + photo.id} download={photo.filename}><Download size={16}/>{tr("下載原始照片")}</a><button className="button" onClick={() => { setPhoto(null); create('photo', photo.trip_id, { record: photo }); }}><Pencil size={15}/>{tr("編輯照片資訊")}</button><button className="icon-button" aria-label={tr("刪除照片")} onClick={() => { setPhoto(null); setPendingDelete({ entity: 'photo', record: photo }); }}><Trash2 size={17}/></button></div></div></>}</dialog>
    </div>;
}
function memoriesByStop<T extends {trip_id:string;stop_id?:string|null}>(rows:T[],tripId?:string) {
    const result=new Map<string,T[]>();
    if(tripId) for(const row of rows) {
        if(!row.stop_id || row.trip_id!==tripId) continue;
        const group=result.get(row.stop_id);
        if(group) group.push(row);
        else result.set(row.stop_id,[row]);
    }
    return result;
}
function MemoryPhoto({photo}:{photo:GuestPhoto}) {
    return <Image unoptimized width={72} height={72} loading="lazy" src={photo.local_url || '/api/photos/'+photo.id} alt={photo.caption || photo.filename}/>;
}
function SearchBox({ value, set, placeholder }: {
    value: string;
    set: (s: string) => void;
    placeholder: string;
}) { return <label className="search-box"><Search size={17}/><input value={value} onChange={e => set(e.target.value)} placeholder={placeholder} aria-label={placeholder}/></label>; }
function Actions({ onEdit, onDelete }: {
    onEdit: () => void;
    onDelete: () => void;
}) {
    const { t: tr } = useLanguage(); return <div className="actions"><button className="icon-button" aria-label={tr("編輯紀錄")} onClick={onEdit}><Pencil size={16}/></button><button className="icon-button" aria-label={tr("刪除紀錄")} onClick={onDelete}><Trash2 size={16}/></button></div>; }
function Empty({ icon: Icon, title, text, action, onClick }: {
    icon: LucideIcon; title: string; text: string; action: string; onClick: () => void;
}) { return <div className="empty-state"><Icon size={40} strokeWidth={1.3}/><h3>{title}</h3><p>{text}</p><button className="button primary" onClick={onClick}>{action}</button></div>; }
function Fields({ modal, trips, stops }: {
    stops:Itinerary[];
    modal: NonNullable<Modal>;
    trips: Trip[];
}) {
    const { language, t: tr } = useLanguage();
    const r: Draft = modal.record ?? {};
    const [tripId, setTripId] = useState(modal.tripId ?? trips[0]?.id ?? '');
    const t = trips.find(t => t.id === tripId);
    const field = (name: string, label: string, type = 'text', value: string | number = '', extra: InputHTMLAttributes<HTMLInputElement> = {}) => <label key={name + tripId} className="field">{label}<input name={name} type={type} defaultValue={value} required maxLength={160} {...extra}/></label>;
    const date = () => field('date', tr("日期"), 'date', r.date || t?.start_date || today(), modal.entity === 'photo' ? {} : { min: t?.start_date, max: t?.end_date });
    return <div className="fields">{modal.entity !== 'trip' && (modal.entity!=='place' || trips.length>0) && <label className="field">
        {modal.entity==='place' ? tr("關聯旅行（選填）") : tr("所屬旅行")}
        <select name="trip_id" value={tripId} onChange={e => setTripId(e.target.value)} disabled={!!r.id} required={modal.entity!=='place'}>
            {modal.entity==='place' && <option value="">{tr("不綁定旅行")}</option>}
            {trips.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>{!!r.id && <input type="hidden" name="trip_id" value={tripId}/>}</label>}
    {modal.entity === 'trip' && <>{field('title', tr("旅行名稱"), 'text', r.title || '', { placeholder: tr("例如：東京，慢慢走") })}<div className="field-pair">{field('country', tr("國家／地區"), 'text', r.country || '', { placeholder: tr("日本"), list: 'countries' })}{field('city', tr("主要城市"), 'text', r.city || '', { placeholder: tr("東京"), list: 'cities' })}</div><div className="field-pair">{field('start_date', tr("出發日期"), 'date', r.start_date || today())}{field('end_date', tr("回程日期"), 'date', r.end_date || today())}</div><label className="field">{tr("旅行備忘")}<textarea name="description" defaultValue={r.description || ''} rows={3} maxLength={3000} placeholder={tr("這趟旅行，你最期待什麼？")}/></label></>}
    {modal.entity === 'place' && <><FootprintFields key={tripId} record={modal.record && 'name' in modal.record ? modal.record : undefined} trip={t}/>{date()}</>}
    {(modal.entity==='diary'||modal.entity==='photo') && <label className="field">{tr("關聯站點（選填）")}
        <select key={tripId} name="stop_id" defaultValue={r.stop_id||''}>
            <option value="">{tr("不指定站點")}</option>
            {stops.filter(s=>s.trip_id===tripId).sort(compareStops).map(s=><option key={s.id} value={s.id}>{s.date} · {s.time} {s.title}</option>)}
        </select></label>}
    {modal.entity === 'diary' && <><div className="field-pair">{date()}<label className="field">{tr("今天的心情")}<select name="mood" defaultValue={r.mood || '開心'}>{Object.keys(moods).map(m => <option key={m} value={m}>{tr(m)}</option>)}</select></label></div>{field('title', tr("日記標題"), 'text', r.title || '', { placeholder: tr("替這一刻取個名字") })}<label className="field">{tr("日記內容")}<textarea name="body" defaultValue={r.body || ''} rows={7} required maxLength={12000} placeholder={tr("寫下照片裡看不見的事，像那天的風，還有當時的心情……")}/></label></>}
    {modal.entity === 'itinerary' && <><div className="field-pair">{date()}{field('time', tr("時間（選填）"), 'time', r.time || '', { required: false })}</div><label className="field">{tr("類型")}<select name="category" defaultValue={r.category || "景點"}>{["景點", "交通", "住宿", "美食", "其他"].map(v => <option key={v} value={v}>{tr(v)}</option>)}</select></label>{field('title', tr("這一站的名稱"), 'text', r.title || '', { placeholder: tr("例如：淺草散步") })}<StopSearch key={tripId} country={t?.country} city={t?.city} lat={r.lat} lng={r.lng} address={r.address}/><PriorTransport plan={readTransport(r.transport_plan)}/><div className="field-pair"><label className="field">{tr("從上一站怎麼來")}<select name="transport_mode" defaultValue={r.transport_mode || ''}><option value="">{tr("未指定")}</option>{transportModes.map(mode=><option key={mode} value={mode}>{tr(mode)}</option>)}</select></label>{field('transport_minutes',tr("從上一站過來約需幾分鐘"),'number',r.transport_minutes ?? '',{required:false,min:0,max:1440,step:1})}</div>{field('cost', tr("預估花費（新台幣）"), 'number', r.cost || 0, { min: 0, max: 10000000, step: 1 })}<label className="field">{tr("備忘")}<textarea name="note" defaultValue={r.note || ''} maxLength={3000} rows={3} placeholder={tr("住宿地址、交通方式、訂位資訊…")}/></label></>}
    {modal.entity === 'task' && field('title', tr("準備項目"), 'text', r.title || '', { placeholder: tr("例如：訂機票、確認護照、買網卡") })}
    {modal.entity === 'photo' && <>{date()}{field('city', tr("城市／分類"), 'text', r.city || '', { list: 'cities' })}{field('country',tr("國家／地區（選填）"),'text',r.country || '',{required:false})}{field('region',tr("行政區（選填）"),'text',r.region || '',{required:false})}<label className="field">{tr("照片說明")}<textarea name="caption" defaultValue={r.caption || ''} rows={3} maxLength={1000}/></label><p className="helper">{tr("原始資訊：{source}", { source: formatPhotoSource(language, r.source || "") })}</p></>}
    <datalist id="cities">{cities.map(c => <option key={c[0]} value={c[0]}/>)}</datalist><datalist id="countries">{Array.from(new Set(cities.map(c => c[1]))).map(c => <option key={c} value={c}/>)}</datalist></div>;
}

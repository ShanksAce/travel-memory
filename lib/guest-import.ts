import { compareStops } from './legs.ts';
import { emptyData, type Data } from './model.ts';
import type { GuestState } from './guest';

export type ConfirmGuestCopy = (title: string) => boolean | Promise<boolean>;
type GuestStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type GuestUpdate = (update: (current: GuestState) => GuestState) => Promise<GuestState>;
type Mark = { id: string; hash?: string; pending?: boolean };
type Row = Data[keyof Data][number];
const entities = {
    trips: 'trip', places: 'place', diaries: 'diary', itinerary: 'itinerary', tasks: 'task', photos: 'photo',
} as const;
type Table = keyof typeof entities;
type ImportGroup = { tripId:string; title:string; items:{table:Table; row:Row; key:string}[] };
const tables = Object.keys(entities) as Table[];
const failed = '無法確認帳號是否已收到所有紀錄，訪客資料仍保留，請稍後重試。';

// Compare only user-editable values. D1 fills optional fields that are absent in older journals.
const defaults = {
    trips: { title: '', country: '', city: '', start_date: '', end_date: '', description: '' },
    places: { name: '', country: '', city: '', lat: null, lng: null, date: '' },
    diaries: { stop_id:null, date: '', mood: '', title: '', body: '' },
    itinerary: { date: '', time: '', category: '', title: '', note: '', cost: 0, lat: null, lng: null,
        address: '', transport_mode: '', transport_minutes: null, transport_plan: '', sort_order: null },
    tasks: { title: '', done: 0 },
    photos: { stop_id:null, date: '', city: '', country: '', region: '', caption: '' },
};
function fields(table: Table, row: Row) {
    return Object.fromEntries(Object.entries(defaults[table]).map(([key, fallback]) => {
        const value = (row as Record<string, unknown>)[key] ?? fallback;
        if (table === 'photos' && key !== 'caption' && typeof value === 'string') return [key, value.trim()];
        return [key, value];
    }));
}
async function fingerprint(table: Table, row: Row) {
    const content=fields(table,row);
    // Keep legacy retry fingerprints stable for days that still use time order.
    if(table==='itinerary' && content.sort_order==null) delete content.sort_order;
    if(content.stop_id==null) delete content.stop_id;
    const bytes = new TextEncoder().encode(JSON.stringify(content));
    return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
}
function index(data: Data) {
    const rows = new Map<string, Row>();
    for (const table of tables) for (const row of data[table]) rows.set(table + ':' + row.id, row);
    return rows;
}

export async function importGuestRecords(
    email: string, snapshot: () => Promise<GuestState>, update: GuestUpdate,
    storage: GuestStorage, request: typeof fetch, confirmCopy?: ConfirmGuestCopy,
) {
    const local = await snapshot();
    const key = 'travel-guest-import-' + email;
    const prior = JSON.parse(storage.getItem(key) || '{}');
    const marks: Record<string, Mark> = prior.version === 2 ? prior.items : {};
    const persist = () => storage.setItem(key, JSON.stringify({ version: 2, items: marks }));
    const groups: ImportGroup[] = local.data.trips.map(trip => ({tripId:trip.id, title:trip.title, items:[]}));
    const trips = new Map(groups.map(group => [group.tripId, group]));
    if (trips.has('') || trips.size !== groups.length) throw Error(failed);
    const localKeys = new Set<string>();
    for (const table of tables) {
        const rows = table === 'itinerary' ? [...local.data.itinerary].sort(compareStops) : local.data[table];
        for (const row of rows) {
            const itemKey = table + ':' + row.id;
            if (localKeys.has(itemKey)) throw Error(failed);
            const item = { table, row, key:itemKey };
            if (table === 'places' && 'trip_id' in row && row.trip_id === '' && 'name' in row) {
                // Each standalone visit retries independently, even for repeated visits to one city.
                groups.push({tripId:'', title:[row.country,row.city,row.date].join(' · '), items:[item]});
            } else {
                const group = trips.get(table !== 'trips' && 'trip_id' in row ? row.trip_id : row.id);
                if (!group) throw Error(failed);
                group.items.push(item);
            }
            localKeys.add(itemKey);
        }
    }
    if (!groups.length) return 0;
    async function api<T = {id: string}>(url: string, init?: RequestInit): Promise<T> {
        const response = await request(url, init).catch(() => { throw Error(failed); });
        const result = await response.json().catch(() => { throw Error(failed); }) as T & {error?: string};
        if (!response.ok) throw Error(result.error || failed);
        return result;
    }
    const account = Object.keys(prior).length ? index(await api<Data>('/api/data')) : new Map<string, Row>();
    // v0.3.2 only kept IDs. Resolve each table from either side, including guest deletions,
    // before persisting any updates for other trips.
    if (prior.version !== 2) for (const [guestId, id] of Object.entries(prior)) {
        if (typeof id !== 'string') continue;
        for (const table of tables) {
            const key = table + ':' + guestId;
            if (localKeys.has(key) || account.has(table + ':' + id)) marks[key] = { id };
        }
    }
    // A previously uploaded child may have been deleted locally during an interruption.
    // Preserve the account original and offer a separate copy of just the affected trip.
    const removedFrom = new Set<string>();
    for (const [key, mark] of Object.entries(marks)) {
        if (localKeys.has(key)) continue;
        const remote = account.get(key.split(':', 1)[0] + ':' + mark.id);
        if (remote && 'trip_id' in remote) removedFrom.add(remote.trip_id);
    }
    // A trip's server ID becomes available only after its first save.
    const mappedTrip = (tripId:string) => tripId === '' ? '' : marks['trips:' + tripId]?.id;
    for (const {tripId:localTripId, title, items} of groups) {
        const remoteTripId = mappedTrip(localTripId);
        let conflict = !!remoteTripId && removedFrom.has(remoteTripId);
        for (const item of items) {
            if (conflict) break;
            const mark = marks[item.key];
            if (!mark) continue;
            const remote = account.get(item.table + ':' + mark.id);
            if (!remote && mark.pending) continue;
            if (remote && (!('trip_id' in remote) || remote.trip_id === remoteTripId)) {
                const hash = await fingerprint(item.table, remote);
                if (hash === mark.hash || hash === await fingerprint(item.table, item.row)) continue;
            }
            conflict = true;
            break;
        }
        if (conflict) {
            if (!await confirmCopy?.(title)) throw Error('匯入已暫停，訪客紀錄仍保留在此瀏覽器。');
            for (const entry of items) delete marks[entry.key];
            persist();
        }
        // Only defer linked entries. Keep legacy interrupted imports in their original order.
        const linked=({row}:typeof items[number])=>Number('stop_id' in row && !!row.stop_id);
        for (const {table, row: localRow, key: itemKey} of [...items].sort((a,b)=>linked(a)-linked(b))) {
            let row=localRow;
            if('stop_id' in localRow && localRow.stop_id) {
                const stop_id=marks['itinerary:'+localRow.stop_id]?.id;
                if(!stop_id) throw Error(failed);
                row={...localRow,stop_id};
            }
            const saved = marks[itemKey];
            const remote = saved && account.get(table + ':' + saved.id);
            const hash = await fingerprint(table, row);
            const id = saved?.id ?? crypto.randomUUID();
            if (!remote || hash !== await fingerprint(table, remote)) {
                const tripId = mappedTrip(localTripId);
                // Persist the new ID before sending. If the response is lost, the next
                // attempt can find the committed row without creating another copy.
                if (!remote) {
                    marks[itemKey] = { id, hash, pending: true };
                    persist();
                }
                const data = fields(table, row);
                let result;
                if (!remote && table === 'photos' && 'filename' in row) {
                    const file = local.files[row.id];
                    if (!file) throw Error('照片檔案遺失，請先檢查訪客備份。');
                    const form = new FormData();
                    form.set('trip_id', tripId);
                    form.set('import_id', id);
                    form.set('file', file, row.filename);
                    form.set('source', row.source);
                    for (const [name, value] of Object.entries(data)) if(value!=null) form.set(name, String(value));
                    result = await api('/api/photos', { method: 'POST', body: form });
                } else {
                    const target = remote ? { id, if_unchanged: fields(table, remote) } : { import_id: id };
                    result = await api('/api/actions', {
                        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Travel-Import': '1' },
                        body: JSON.stringify({ action: 'save', entity: entities[table], trip_id: tripId, data, ...target }),
                    });
                }
                if (result.id !== id) throw Error(failed);
            }
            marks[itemKey] = { id, hash };
            persist();
        }
    }

    // Only a fresh server read can confirm the full import, including already mapped items.
    const verified = index(await api<Data>('/api/data'));
    for (const {tripId, items} of groups) for (const {table, row, key: itemKey} of items) {
        const mark = marks[itemKey];
        const remote = verified.get(table + ':' + mark.id);
        if (!remote || ('trip_id' in remote && remote.trip_id !== mappedTrip(tripId))
            || ('size' in row && (!('size' in remote) || remote.size !== row.size))
            || await fingerprint(table, remote) !== mark.hash) throw Error(failed);
    }
    await update(current => {
        // A tab still running 0.3.2 may have written a journal without a revision.
        if (local.revision !== current.revision || (!local.revision && JSON.stringify(local.data) !== JSON.stringify(current.data)))
            throw Error('訪客紀錄已在其他分頁更新，請重新載入再試。');
        return { data: structuredClone(emptyData), files: {} };
    });
    storage.removeItem(key);
    return groups.length;
}

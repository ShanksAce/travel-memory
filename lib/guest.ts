'use client';
import { accountRequest } from './account-request';
import { emptyData, day, type Data } from './model';
import { reversePhotoLocation } from './photo-location';
import { nearestCity } from './cities';
import { applyGuestRecord, type TravelAction } from './guest-records';
import { reorderDay } from './legs';
import { importGuestRecords, type ConfirmGuestCopy } from './guest-import';
export const loadFailed = '載入失敗，請重新載入。';
export type GuestPhoto = Data['photos'][number] & { local_url?: string };
function openStore(signal?: AbortSignal): Promise<IDBDatabase> {
    return new Promise((resolve,reject)=>{
        signal?.throwIfAborted();
        const request = indexedDB.open('travel-memory-guest',1);
        let cancelled = false;
        const cancel = () => {
            cancelled = true;
            signal?.removeEventListener('abort',cancel);
            reject(Error('無法開啟瀏覽器儲存空間。'));
        };
        signal?.addEventListener('abort',cancel,{once:true});
        request.onblocked = request.onerror = cancel;
        request.onupgradeneeded = () => request.result.createObjectStore('state');
        request.onsuccess = () => {
            signal?.removeEventListener('abort',cancel);
            // An open request cannot be aborted. Release connections arriving after a retry.
            if (cancelled) request.result.close();
            else resolve(request.result);
        };
    });
}
export type GuestState = {
    data: Data;
    files: Record<string, Blob>;
    revision?: string;
};

// Read and check the latest revision inside the same IndexedDB transaction as the write.
async function journal(update?: (current: GuestState) => GuestState, signal?: AbortSignal): Promise<GuestState> {
    const db = await openStore(signal);
    let reading: IDBTransaction | undefined;
    const cancel = () => {
        try { reading?.abort(); } catch { /* transaction already finished */ }
    };
    try {
        signal?.throwIfAborted();
        return await new Promise<GuestState>((resolve, reject) => {
            const tx = db.transaction('state', update ? 'readwrite' : 'readonly');
            if (signal && !update) {
                reading = tx;
                signal.addEventListener('abort',cancel,{once:true});
            }
            const records = tx.objectStore('state');
            const request = records.get('journal');
            let state: GuestState;
            request.onsuccess = () => {
                try {
                    state = request.result ?? { data: structuredClone(emptyData), files: {} };
                    if (update) {
                        state = { ...update(state), revision: crypto.randomUUID() };
                        records.put(state, 'journal');
                    }
                } catch (error) {
                    reject(error);
                    tx.abort();
                }
            };
            tx.oncomplete = () => resolve(state);
            tx.onabort = () => reject(Error('瀏覽器儲存失敗，可能空間不足。請先匯出備份。'));
        });
    } finally {
        signal?.removeEventListener('abort',cancel);
        db.close();
    }
}

export function guestSnapshot(signal?: AbortSignal) { return journal(undefined,signal); }
export function updateGuest(update: (current: GuestState) => GuestState) { return journal(update); }
function store(write?: GuestState) {
    if (!write) return guestSnapshot();
    return updateGuest(current => {
        if (write.revision !== current.revision) throw Error('訪客紀錄已在其他分頁更新，請重新載入再試。');
        return write;
    });
}
export async function guestData(signal?: AbortSignal) {
    const {data,files}=await guestSnapshot(signal);
    signal?.throwIfAborted();
    data.photos=data.photos.map(p=>({...p,local_url:files[p.id]?URL.createObjectURL(files[p.id]):''}));
    return data;
}
export async function guestAction(input: TravelAction) {
 const state=await store(), data=state.data;
 if(input.action==='seed') {
    const {sampleCopy} = await import('./trip-samples').catch(()=>{ throw Error(loadFailed); });
    const {trip,stops,photos,diaries,tasks} = sampleCopy(input.data, 'guest');
    if (!data.trips.some(t=>t.id===trip.id)) {
        data.trips.push(trip);
        data.itinerary.push(...stops);
        await Promise.all(photos.map(async photo=>{
            const response=await fetch('/trip-samples/'+photo.filename);
            const file=await response.blob();
            if(!response.ok || file.size!==photo.size || file.type!==photo.content_type) throw Error('無法讀取範本照片，請重試。');
            state.files[photo.id]=file;
        }));
        data.photos.push(...photos);
        data.diaries.push(...diaries);
        data.tasks.push(...tasks);
        await store(state);
    }
    return {ok:true,id:trip.id};
 }
 if(input.action==='reorder') {
    const {date,original,order}=input.data;
    const stops=data.itinerary.filter(s=>s.trip_id===input.trip_id && s.date===date);
    const changes=reorderDay(stops,original,order);
    const byId=new Map(changes.map(row=>[row.id,row]));
    for(const stop of stops) Object.assign(stop,byId.get(stop.id));
    await store(state);
    return {ok:true};
 }
 const result = applyGuestRecord(data, state.files, input);
 await store(state);
 return result;
}
export async function guestUpload(form:FormData){const state=await store(),file=form.get('file'),trip=state.data.trips.find(t=>t.id===form.get('trip_id'));if(!trip||!(file instanceof File))throw Error('請先建立旅行並選擇照片。');if(file.size>12*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('請上傳 12 MB 以內的 JPEG、PNG 或 WebP。');
 const {parse}=await import('exifr').catch(()=>{ throw Error(loadFailed); });
 let exif:{DateTimeOriginal?:unknown;CreateDate?:unknown;latitude?:number;longitude?:number}={};try{exif=await parse(await file.arrayBuffer(),{gps:true})||{};}catch{}
 const taken=exif.DateTimeOriginal||exif.CreateDate, date=form.get('use_selected_date')==='1'?day.parse(form.get('date')):taken instanceof Date&&!isNaN(taken.getTime())?[taken.getFullYear(),String(taken.getMonth()+1).padStart(2,'0'),String(taken.getDate()).padStart(2,'0')].join('-'):trip.start_date;
 const lat=typeof exif.latitude==='number'&&Math.abs(exif.latitude)<=90?exif.latitude:null,lng=typeof exif.longitude==='number'&&Math.abs(exif.longitude)<=180?exif.longitude:null;
 const suggested=lat!==null&&lng!==null?nearestCity(lat,lng):null;
 const location=form.get('lookup_region')==='1'&&lat!==null&&lng!==null?await reversePhotoLocation(lat,lng):null;
 const stop_id=String(form.get('stop_id')||'')||null;
 if(stop_id && !state.data.itinerary.some(s=>s.id===stop_id && s.trip_id===trip.id)) throw Error('找不到這筆紀錄。');
 const city=location?.city || suggested?.city || (lat!==null&&lng!==null?'待確認地點':trip.city),id=crypto.randomUUID();state.files[id]=file;state.data.photos.push({id,stop_id,trip_id:trip.id,filename:file.name,content_type:file.type,size:file.size,date,city,country:location?.country||suggested?.country||(lat===null||lng===null?trip.country:''),region:location?.region||'',lat,lng,source:form.get('use_selected_date')!=='1'&&taken instanceof Date?'EXIF 拍攝日期':'旅行日期／旅行地點',caption:''});await store(state);return {ok:true,id};}

export async function importGuest(email: string, userId: string, confirmCopy?: ConfirmGuestCopy) {
    const run = () => importGuestRecords(email, guestSnapshot, updateGuest, localStorage,
        (url, init) => fetch(url, accountRequest(userId, init)), confirmCopy);
    return navigator.locks ? navigator.locks.request('travel-guest-import', run) : run();
}

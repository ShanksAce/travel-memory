import { z } from 'zod';
import { day, stopRef, tripInput, placeInput, diaryInput, itineraryInput, taskInput } from './model.ts';

const id=z.string().min(1).max(150);
const child=z.object({id,trip_id:id});
export const maxPhotoBytes=12*1024*1024;
const records=z.object({
    trips:tripInput.and(z.object({id,created_at:z.string().max(50)})).array().max(1000),
    // Only an explicit empty trip_id on a footprint means standalone.
    places:child.extend({trip_id:id.or(z.literal(''))}).merge(placeInput).array().max(10000),
    diaries:child.merge(diaryInput).array().max(10000),
    itinerary:child.merge(itineraryInput).array().max(10000),
    tasks:child.merge(taskInput).array().max(10000),
});
export const photoMetadata=child.extend({
        stop_id:stopRef,
        filename:z.string().min(1).max(200), content_type:z.enum(['image/jpeg','image/png','image/webp']),
        size:z.number().int().positive().max(maxPhotoBytes), date:day, city:z.string().max(160),
        country:z.string().max(160).default(''), region:z.string().max(160).default(''),
        lat:z.number().min(-90).max(90).nullable(), lng:z.number().min(-180).max(180).nullable(),
        source:z.string().max(300),caption:z.string().max(1000),
});
function validateLinks(data:z.infer<typeof records> & {photos:z.infer<typeof photoMetadata>[]},context:z.RefinementCtx) {
    const stops=new Map(data.itinerary.map(s=>[s.id,s.trip_id]));
    for(const row of [...data.photos,...data.diaries]) {
        if(row.stop_id && stops.get(row.stop_id)!==row.trip_id)
            context.addIssue({code:'custom',message:'備份格式無效或缺少照片原始檔。'});
    }
    const tripIds=new Set(data.trips.map(trip=>trip.id));
    for (const key of ['trips','places','diaries','itinerary','tasks','photos'] as const) {
        const seen=new Set<string>();
        for(const row of data[key]) {
            const detached = key==='places' && 'trip_id' in row && row.trip_id==='';
            if(seen.has(row.id) || ('trip_id' in row && !detached && !tripIds.has(row.trip_id))) {
                context.addIssue({code:'custom',path:[key],message:'備份含重複紀錄或找不到所屬旅行。'});
                break;
            }
            seen.add(row.id);
        }
    }
}
// Never reuse IDs from a backup, even when the same trip is restored twice.
export function remapStops<T extends {itinerary:{id:string}[];diaries:{stop_id?:string|null}[];photos:{stop_id?:string|null}[]}>(source:T) {
    const ids=new Map(source.itinerary.map(s=>[s.id,crypto.randomUUID()]));
    const linked=<R extends {stop_id?:string|null}>(row:R)=>row.stop_id ? {...row,stop_id:ids.get(row.stop_id)!} : row;
    return {...source,itinerary:source.itinerary.map(s=>({...s,id:ids.get(s.id)!})),
        diaries:source.diaries.map(linked),photos:source.photos.map(linked)} as T;
}
export const backupSchema=z.object({
    format:z.enum(['travel-memory-backup-v1','travel-memory-guest-v1']),
    ...records.shape,
    photos:photoMetadata.extend({base64:z.string().max(16*1024*1024)}).array().max(1000),
}).superRefine(validateLinks);
export const archiveSchema=z.object({
    format:z.literal('travel-memory-backup-v2'),
    ...records.shape,
    photos:photoMetadata.extend({sha256:z.string().regex(/^[a-f0-9]{64}$/)}).array().max(1000),
}).superRefine(validateLinks);
export type Archive = z.infer<typeof archiveSchema>;
// Standalone footprints are roots like trips. Their IDs also identify a surviving
// copy of an archive when there were no trips or the restored trips were deleted.
export function remapPlaces(places:Archive['places'],ids:Map<string,string>,prefix:string) {
    return places.map(row=>({
        ...row,
        id:(row.trip_id ? '' : prefix)+crypto.randomUUID(),
        trip_id:row.trip_id ? ids.get(row.trip_id)! : '',
    }));
}
export const restorePrefix=(digest:string)=>'restore-'+digest.slice(0,48)+'-';
export async function checksum(bytes:ArrayBuffer) {
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export const maxBackupBytes=32*1024*1024;
export function typeOfPhoto(bytes:Uint8Array) {
    if(bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
    if(bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10') return 'image/png';
    if(String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP') return 'image/webp';
    return '';
}
export function decodeBackupPhoto(photo:z.infer<typeof backupSchema>['photos'][number]) {
    const binary=atob(photo.base64);
    const bytes=new Uint8Array(binary.length);
    for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
    if(bytes.length!==photo.size || typeOfPhoto(bytes)!==photo.content_type) throw Error('備份中的照片內容或大小不符。');
    return bytes;
}

import {archiveSchema, backupSchema, checksum, decodeBackupPhoto, maxBackupBytes, maxPhotoBytes, photoMetadata, remapPlaces, remapStops, restorePrefix, typeOfPhoto, type Archive} from './backup.ts';
import type {Data,Photo} from './model.ts';

// TM02 + uint32 BE length + raw SHA-256 of the JSON index, then the index and the original files.
// Slicing lets us validate and upload one photo at a time, even across a single very large trip.
const magic = 'TM02';
const headerSize = 40;
const invalid = '備份格式無效或缺少照片原始檔。';
const brokenPhoto = '備份中的照片內容或大小不符。';
export type BackupProgress=(current:number,total:number)=>void;
export type ValidatedBackup={index:Archive;files:Blob[];digest:string};

async function checkPhoto(photo:Photo,file:Blob) {
    if(!file || !file.size || file.size!==photo.size || file.size>maxPhotoBytes) throw Error(brokenPhoto);
    const bytes=await file.arrayBuffer();
    if(typeOfPhoto(new Uint8Array(bytes))!==photo.content_type) throw Error(brokenPhoto);
    return checksum(bytes);
}

export async function buildArchive(data:Data,read:(photo:Photo)=>Promise<Blob>,progress?:BackupProgress) {
    const files:Blob[]=[],photos=[];
    for(const photo of data.photos) {
        progress?.(files.length+1,data.photos.length);
        const file=await read(photo);
        photos.push({...photo,sha256:await checkPhoto(photo,file)});
        files.push(file);
    }
    const parsed=archiveSchema.safeParse({...data,format:'travel-memory-backup-v2',photos});
    if(!parsed.success) throw Error(invalid);
    const bytes=new TextEncoder().encode(JSON.stringify(parsed.data));
    if(bytes.length>maxBackupBytes) throw Error('備份清單過大，請分趟下載。');
    const header=new Uint8Array(headerSize);
    header.set(new TextEncoder().encode(magic));
    new DataView(header.buffer).setUint32(4,bytes.length);
    header.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),8);
    return new Blob([header,bytes,...files],{type:'application/octet-stream'});
}

function parseJSON(text:string):unknown {
    try {return JSON.parse(text);}
    catch {throw Error('無法讀取備份 JSON。');}
}

export async function readArchive(file:Blob):Promise<ValidatedBackup> {
    const header=await file.slice(0,headerSize).arrayBuffer();
    if(header.byteLength<headerSize || new TextDecoder().decode(header.slice(0,4))!==magic) {
        // Older guest exports may already exceed the old server limit. Convert these locally.
        if(file.size>128*1024*1024) throw Error('舊版 JSON 超過 128 MB，請先以原裝置重新備份。');
        const parsed=backupSchema.safeParse(parseJSON(await file.text()));
        if(!parsed.success) throw Error(invalid);
        const files:Blob[]=[], photos=[];
        for(const photo of parsed.data.photos){
            let bytes:Uint8Array<ArrayBuffer>;
            try {bytes=decodeBackupPhoto(photo);} catch {throw Error(brokenPhoto);}
            files.push(new Blob([bytes],{type:photo.content_type}));
            photos.push({...photoMetadata.parse(photo),sha256:await checksum(bytes.buffer)});
        }
        const index=archiveSchema.parse({...parsed.data,format:'travel-memory-backup-v2',photos});
        const digest=await checksum(new TextEncoder().encode(JSON.stringify(index)).buffer);
        return {index,files,digest};
    }
    const length=new DataView(header).getUint32(4);
    if(length>maxBackupBytes || headerSize+length>file.size) throw Error(invalid);
    const bytes=await file.slice(headerSize,headerSize+length).arrayBuffer();
    const expected=Array.from(new Uint8Array(header,8),b=>b.toString(16).padStart(2,'0')).join('');
    if(await checksum(bytes)!==expected) throw Error(invalid);
    const parsed=archiveSchema.safeParse(parseJSON(new TextDecoder().decode(bytes)));
    if(!parsed.success) throw Error(invalid);
    const index=parsed.data,files:Blob[]=[];
    let offset=headerSize+length;
    if(index.photos.reduce((sum,p)=>sum+p.size,offset)!==file.size) throw Error(invalid);
    for(const photo of index.photos) {
        const image=file.slice(offset,offset+photo.size,photo.content_type);
        if(await checkPhoto(photo,image)!==photo.sha256) throw Error(brokenPhoto);
        offset+=photo.size;
        files.push(image);
    }
    return {index,files,digest:expected};
}

export function addGuestBackup(state:{data:Data;files:Record<string,Blob>},backup:ValidatedBackup) {
    const prefix=restorePrefix(backup.digest);
    if(state.data.trips.some(trip=>trip.id.startsWith(prefix)) ||
        state.data.places.some(place=>!place.trip_id && place.id.startsWith(prefix))) return false;
    const ids=new Map<string,string>();
    for(const trip of backup.index.trips) {
        const id=prefix+crypto.randomUUID();
        ids.set(trip.id,id);
        state.data.trips.push({...trip,id});
    }
    const restoredData=remapStops(backup.index);
    state.data.places.push(...remapPlaces(restoredData.places,ids,prefix));
    for(const table of ['itinerary','diaries','tasks'] as const) {
        for(const row of restoredData[table]) {
            const list:Data[typeof table][number][]=state.data[table];
            list.push({...row,id:table==='itinerary'?row.id:crypto.randomUUID(),trip_id:ids.get(row.trip_id)!});
        }
    }
    for(const [i,photo] of restoredData.photos.entries()) {
        const id=crypto.randomUUID();
        state.data.photos.push({...photoMetadata.parse(photo),id,trip_id:ids.get(photo.trip_id)!});
        state.files[id]=backup.files[i];
    }
    return true;
}

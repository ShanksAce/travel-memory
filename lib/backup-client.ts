'use client';

import type { Data } from './model';
import { accountRequest } from './account-request.ts';
import { guestSnapshot, updateGuest } from './guest';
import { addGuestBackup, buildArchive, readArchive, type BackupProgress } from './backup-archive.ts';
import { maxBackupBytes } from './backup.ts';

async function checkDownload(response:Response, fallback:string) {
    if(response.ok) return;
    const result=await response.json().catch(()=>null) as {error?:string}|null;
    throw Error(result?.error || fallback);
}

export async function readBackupData(guest:boolean,userId?:string) {
    if (guest) return (await guestSnapshot()).data;
    const response=await fetch('/api/data',accountRequest(userId));
    await checkDownload(response,'無法讀取旅行資料，請重新登入後再試。');
    return await response.json() as Data;
}

export function selectTrip(data:Data,tripId?:string):Data {
    if(!tripId)return data;
    const trips=data.trips.filter(trip=>trip.id===tripId);
    if(!trips.length) throw Error('找不到這趟旅行。');
    const belongs=(row:{trip_id:string})=>row.trip_id===tripId;
    return {trips,places:data.places.filter(belongs),diaries:data.diaries.filter(belongs),
        tasks:data.tasks.filter(belongs),itinerary:data.itinerary.filter(belongs),photos:data.photos.filter(belongs)};
}

export async function downloadFullBackup({guest,userId,tripId,progress}:{
    guest:boolean;userId?:string;tripId?:string;progress?:BackupProgress;
}) {
    const local=guest?await guestSnapshot():null;
    const data=selectTrip(local?.data??await readBackupData(false,userId),tripId);
    const blob=await buildArchive(data,async photo=>{
        if(local) {
            const file=local.files[photo.id];
            if(!file) throw Error('照片檔案遺失，請先檢查訪客備份。');
            return file;
        }
        const image=await fetch('/api/photos/'+encodeURIComponent(photo.id),accountRequest(userId));
        await checkDownload(image,'有照片無法下載，請稍後重新備份。');
        return image.blob();
    },progress);
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download='travel-memory-'+new Date().toISOString().slice(0,10)+'.tmbackup';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
}

type RestoreResult={duplicate?:boolean;trips?:number;standalonePlaces?:number};

export async function restoreFullBackup(file:File,guest:boolean,progress?:BackupProgress,userId?:string):Promise<RestoreResult> {
    async function send<T>(path:string,init:RequestInit) {
        const response=await fetch('/api/backup'+path,accountRequest(userId,init));
        const result=await response.json() as T & {error?:string};
        if(!response.ok) throw Error(result.error||'無法還原備份。');
        return result;
    }
    // Keep the original server-side digest for previously restored v1 files.
    const legacy=await file.slice(0,4).text()!=='TM02';
    const post={method:'POST',headers:{'Content-Type':'application/json'}};
    if(!guest && legacy && file.size<=maxBackupBytes) return send('',{...post,body:file});
    const backup=await readArchive(file);
    if(guest) {
        let duplicate=false;
        await updateGuest(state=>{
            duplicate=!addGuestBackup(state,backup);
            return state;
        });
        return {duplicate,trips:backup.index.trips.length,standalonePlaces:backup.index.places.filter(p=>!p.trip_id).length};
    }
    const body=JSON.stringify(backup.index);
    const plan=await send<{digest:string;missing:number[];duplicate?:boolean}>('?phase=prepare',{...post,body});
    if(plan.duplicate) return {duplicate:true};
    for(const [i,index] of plan.missing.entries()) {
        progress?.(i+1,plan.missing.length);
        const params=new URLSearchParams({index:String(index),digest:plan.digest,hash:backup.index.photos[index].sha256});
        await send('?'+params,{method:'PUT',body:backup.files[index]});
    }
    return send('',{...post,body});
}

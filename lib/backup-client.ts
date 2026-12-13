'use client';

import type { Data } from './model';
import { guestSnapshot, updateGuest } from './guest';
import { addGuestBackup, buildArchive, readArchive, type BackupProgress } from './backup-archive.ts';
import { maxBackupBytes } from './backup.ts';

export async function readBackupData(guest:boolean) {
    if (guest) return (await guestSnapshot()).data;
    const response=await fetch('/api/data');
    if(!response.ok) throw Error('無法讀取旅行資料，請重新登入後再試。');
    return await response.json() as Data;
}

function selectTrip(data:Data,tripId?:string):Data {
    if(!tripId)return data;
    const trips=data.trips.filter(trip=>trip.id===tripId);
    if(!trips.length) throw Error('找不到這趟旅行。');
    const belongs=(row:{trip_id:string})=>row.trip_id===tripId;
    return {trips,places:data.places.filter(belongs),diaries:data.diaries.filter(belongs),
        tasks:data.tasks.filter(belongs),itinerary:data.itinerary.filter(belongs),photos:data.photos.filter(belongs)};
}

export async function downloadFullBackup({guest,tripId,progress}:{
    guest:boolean;tripId?:string;progress?:BackupProgress;
}) {
    const local=guest?await guestSnapshot():null;
    const data=selectTrip(local?.data??await readBackupData(false),tripId);
    const blob=await buildArchive(data,async photo=>{
        if(local) {
            const file=local.files[photo.id];
            if(!file) throw Error('照片檔案遺失，請先檢查訪客備份。');
            return file;
        }
        const image=await fetch('/api/photos/'+encodeURIComponent(photo.id));
        if(!image.ok) throw Error('有照片無法下載，請稍後重新備份。');
        return image.blob();
    },progress);
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download='travel-memory-'+new Date().toISOString().slice(0,10)+'.tmbackup';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
}

type RestoreResult={duplicate?:boolean;trips?:number};
async function send<T>(path:string,init:RequestInit) {
    const response=await fetch('/api/backup'+path,init);
    const result=await response.json() as T & {error?:string};
    if(!response.ok) throw Error(result.error||'無法還原備份。');
    return result;
}

export async function restoreFullBackup(file:File,guest:boolean,progress?:BackupProgress):Promise<RestoreResult> {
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
        return {duplicate,trips:backup.index.trips.length};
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

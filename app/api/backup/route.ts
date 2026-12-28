import { mediaLease, checkSpace, throttle } from '../../../lib/write-limits';
import { ApiError, bucket, checkOrigin, db, failure, identity } from '../../../lib/server';
import { archiveSchema, backupSchema, checksum, decodeBackupPhoto, maxBackupBytes, maxPhotoBytes, photoMetadata, remapPlaces, remapStops, restorePrefix, typeOfPhoto } from '../../../lib/backup';

// A retry reuses its verified bytes. A different user or image never shares the same object key.
function photoKey(userId:string,digest:string,index:number,hash:string,type:string) {
    return `${userId}/backup/${digest}/${index}-${hash}.${type.split('/')[1]}`;
}

async function stagedPhotos(userId:string,digest:string) {
    const sizes=new Map<string,number>();
    let cursor:string|undefined;
    do {
        const page=await bucket().list({prefix:`${userId}/backup/${digest}/`,cursor});
        for(const object of page.objects) sizes.set(object.key,object.size);
        cursor=page.truncated?page.cursor:undefined;
    } while(cursor);
    return sizes;
}

export async function PUT(request:Request) {
    let release: (() => Promise<void>) | undefined;
    try {
        checkOrigin(request);
        const user=await identity(request);
        await throttle('backup:'+user.userId,90);
        const query=new URL(request.url).searchParams;
        const digest=query.get('digest')||'',position=query.get('index')||'',hash=query.get('hash')||'';
        if(!/^[0-9a-f]{64}$/.test(digest) || !/^[0-9a-f]{64}$/.test(hash) || !/^\d{1,3}$/.test(position))
            throw new ApiError(400,'找不到備份內容。');
        const size=Number(request.headers.get('content-length'));
        if(!Number.isInteger(size) || size<1 || size>maxPhotoBytes)
            throw new ApiError(413,'每張照片上限 12 MB。');
        const bytes=await request.arrayBuffer();
        const type=typeOfPhoto(new Uint8Array(bytes));
        if(bytes.byteLength!==size || !type || await checksum(bytes)!==hash)
            throw new ApiError(400,'備份中的照片內容或大小不符。');
        const key=photoKey(user.userId,digest,Number(position),hash,type);
        release=await mediaLease(user.userId);
        await checkSpace(user.userId,bytes.byteLength,1,key);
        await bucket().put(key,bytes,{httpMetadata:{contentType:type}});
        return Response.json({ok:true});
    } catch(error) {return failure(error);} finally {await release?.();}
}

export async function POST(request:Request) {
    let release: (() => Promise<void>) | undefined;
    const uploaded: string[]=[];
    let commitUncertain=false;
    try {
        checkOrigin(request);
        const user=await identity(request);
        await throttle('backup:'+user.userId,90);
        if (Number(request.headers.get('content-length'))>maxBackupBytes) throw new ApiError(413,'單次還原上限 32 MB。');
        const reader=request.body?.getReader();
        if(!reader) throw new ApiError(400,'找不到備份內容。');
        const decoder=new TextDecoder();
        let size=0, raw='';
        while(true) {
            const {done,value}=await reader.read();
            if(done) break;
            size+=value.byteLength;
            if(size>maxBackupBytes){await reader.cancel();throw new ApiError(413,'單次還原上限 32 MB。');}
            raw+=decoder.decode(value,{stream:true});
        }
        raw+=decoder.decode();
        let json:unknown;
        try {json=JSON.parse(raw);} catch {throw new ApiError(400,'無法讀取備份 JSON。');}
        const archive=archiveSchema.safeParse(json);
        const parsed=archive.success?archive:backupSchema.safeParse(json);
        if(!parsed.success) throw new ApiError(400,'備份格式無效或缺少照片原始檔。');
        const data=parsed.data;
        const digest=await checksum(new TextEncoder().encode(JSON.stringify(data)).buffer);
        release=await mediaLease(user.userId);
        const previous=()=>db().prepare('SELECT digest FROM backup_restores WHERE user_id=? AND digest=?').bind(user.userId,digest).first();
        const prefix=restorePrefix(digest);
        const seen=await previous();
        // Older JSON restores used unrelated UUIDs. Keep their original deduplication rule.
        // D1 limits pattern length for LIKE/GLOB. This is a literal prefix.
        const live = 'SELECT id FROM trips WHERE user_id=? AND instr(id,?)=1 ' +
            'UNION ALL SELECT id FROM standalone_places WHERE user_id=? AND instr(id,?)=1 LIMIT 1';
        const copyArgs=[user.userId,prefix,user.userId,prefix];
        const hasCopy=()=>db().prepare(live).bind(...copyArgs).first();
        if(seen && (!archive.success || await hasCopy()))
            return Response.json({ok:true,duplicate:true});
        if(data.format==='travel-memory-backup-v2') {
            const preparing=new URL(request.url).searchParams.get('phase')==='prepare';
            if (preparing) await checkSpace(user.userId,0,0,undefined,true);
            const sizes=await stagedPhotos(user.userId,digest);
            const missing=data.photos.flatMap((p,i)=>sizes.get(photoKey(user.userId,digest,i,p.sha256,p.content_type))===p.size?[]:[i]);
            if(preparing) {
                if(missing.length) await checkSpace(user.userId,missing.reduce((n,i)=>n+data.photos[i].size,0),missing.length);
                return Response.json({digest,missing});
            }
            if(missing.length) throw new ApiError(400,'備份格式無效或缺少照片原始檔。');
        }
        if(!archive.success && data.photos.length)
            await checkSpace(user.userId,data.photos.reduce((n,p)=>n+p.size,0),data.photos.length,undefined,true);
        const statements=[db().prepare('INSERT INTO backup_restores(user_id,digest) VALUES(?,?)').bind(user.userId,digest)];
        // Release an obsolete guard only in the same transaction as the new restore.
        // A concurrent retry that has already restored a trip keeps its guard.
        if(seen) statements.unshift(db().prepare('DELETE FROM backup_restores WHERE user_id=? AND digest=? AND NOT EXISTS ('+live+')')
            .bind(user.userId,digest,...copyArgs));
        const ids=new Map<string,string>();
        function insert(table:string, record:Record<string,string|number|null|undefined>) {
            const cols=Object.keys(record);
            statements.push(db().prepare('INSERT INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')')
                .bind(...Object.values(record).map(value=>value??null)));
        }
        for(const {id,...trip} of data.trips) {
            const newId=(archive.success?prefix:'')+crypto.randomUUID();
            ids.set(id,newId);
            insert('trips',{...trip,id:newId,user_id:user.userId});
        }
        const restoredData=remapStops(data);
        const places=remapPlaces(restoredData.places,ids,prefix);
        for(const {trip_id,...place} of places) {
            if(trip_id) insert('places',{...place,trip_id});
            else insert('standalone_places',{...place,user_id:user.userId});
        }
        const summary={ok:true,trips:data.trips.length,standalonePlaces:places.filter(p=>!p.trip_id).length};
        for(const table of ['itinerary','diaries','tasks'] as const)
            for(const row of restoredData[table]) insert(table,{...row,id:table==='itinerary'?row.id:crypto.randomUUID(),trip_id:ids.get(row.trip_id)!});
        for(const [i,photo] of restoredData.photos.entries()) {
            const id=crypto.randomUUID();
            let key=user.userId+'/'+id;
            if('sha256' in photo) key=photoKey(user.userId,digest,i,photo.sha256,photo.content_type);
            else {
                let bytes;
                try {bytes=decodeBackupPhoto(photo);}
                catch {throw new ApiError(400,'備份包含無效的照片。');}
                await bucket().put(key,bytes,{httpMetadata:{contentType:photo.content_type}});
                uploaded.push(key);
            }
            insert('photos',{...photoMetadata.parse(photo),id,trip_id:ids.get(photo.trip_id)!,object_key:key});
        }
        commitUncertain=true;
        try {await db().batch(statements);}
        catch(error) {
            // Leave blobs intact if their records were committed but the reply was lost.
            const firstTrip=ids.values().next().value;
            const root=firstTrip ? 'trips' : 'standalone_places';
            const exists=await db().prepare('SELECT id FROM '+root+' WHERE id=? AND user_id=?')
                .bind(firstTrip ?? places[0]?.id ?? '',user.userId).first();
            if(exists) return Response.json(summary);
            const restored=await previous();
            commitUncertain=false;
            if(restored && (!seen || await hasCopy())) {
                if(uploaded.length) await bucket().delete(uploaded);
                return Response.json({ok:true,duplicate:true});
            }
            throw error;
        }
        return Response.json(summary);
    } catch(error) {
        if(uploaded.length && !commitUncertain) await bucket().delete(uploaded).catch(()=>{});
        return failure(error);
    } finally {await release?.();}
}

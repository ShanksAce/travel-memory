import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as modules from 'node:module';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { buildArchive, readArchive, addGuestBackup } from '../lib/backup-archive.ts';
import { emptyData, type Data } from '../lib/model.ts';
import { tokyoTrip, tokyoStops } from '../lib/tokyo-demo.ts';

const jpeg = readFileSync(new URL('./fixtures/tokyo-exif.jpg', import.meta.url));
// Keep the JPEG decodable by inserting valid COM marker segments after SOI.
function photoOfSize(size:number, value:number) {
    const segments=[jpeg.subarray(0,2)];
    for(let n=size-jpeg.length;n>0;){
        const length=Math.min(n,65536);
        const segment=Buffer.alloc(length,value);
        segment.writeUInt16BE(0xfffe,0);
        segment.writeUInt16BE(length-2,2);
        segments.push(segment);
        n-=length;
    }
    return new Blob([Buffer.concat([...segments,jpeg.subarray(2)])],{type:'image/jpeg'});
}
function sample(files:Blob[]):Data {
    return {...structuredClone(emptyData),trips:[tokyoTrip],itinerary:tokyoStops,
        photos:files.map((file,i)=>({
            id:String(i),stop_id:tokyoStops[0].id,trip_id:tokyoTrip.id,filename:'day-'+i+'.jpg',content_type:file.type,
            size:file.size,date:tokyoTrip.start_date,city:'東京',region:'台東區',lat:null,lng:null,
            source:'旅行日期',caption:'淺草寺',
        }))};
}
test('one 25 MiB trip with five original photos restores once, preserving other guest records',async()=>{
    const files=Array.from({length:5},(_,i)=>photoOfSize(5*1024*1024,65+i));
    const data=sample(files);
    const archive=await buildArchive(data,async p=>files[Number(p.id)]);
    const restored=await readArchive(archive);
    const guest={data:{...structuredClone(emptyData),trips:[tokyoTrip]},files:{} as Record<string,Blob>};
    assert.ok(addGuestBackup(guest,restored));
    assert.ok(!addGuestBackup(guest,restored));
    assert.equal(guest.data.trips.length,2);
    assert.equal(guest.data.photos.length,5);
    assert.equal(guest.data.itinerary.length,tokyoStops.length);
    for(const [i,photo] of guest.data.photos.entries()){
        assert.equal(photo.trip_id,guest.data.trips[1].id);
        assert.notEqual(photo.trip_id,tokyoTrip.id);
        assert.equal(photo.stop_id,guest.data.itinerary[0].id);
        assert.equal(photo.region,'台東區');
        assert.ok(Buffer.from(await guest.files[photo.id].arrayBuffer()).equals(Buffer.from(await files[i].arrayBuffer())));
    }
});
test('a guest can restore the same archive again after deleting all its copies',async()=>{
    const backup=await readArchive(await buildArchive(sample([]),async()=>{throw Error('unexpected photo');}));
    const guest={data:structuredClone(emptyData),files:{}};
    assert.ok(addGuestBackup(guest,backup));
    const oldId=guest.data.trips[0].id;
    assert.ok(!addGuestBackup(guest,backup));
    guest.data=structuredClone(emptyData);
    assert.ok(addGuestBackup(guest,backup));
    assert.notEqual(guest.data.trips[0].id,oldId);
    assert.equal(guest.data.trips.length,1);
});
test('archive checks prevent restoring truncated or altered files and missing originals',async()=>{
    const file=new Blob([jpeg],{type:'image/jpeg'});
    const archive=await buildArchive(sample([file]),async()=>file);
    await assert.rejects(readArchive(archive.slice(0,-1)));
    await assert.rejects(readArchive(new Blob([archive.slice(0,-1),'!'])));
    await assert.rejects(readArchive(new Blob([archive.slice(0,40),'!',archive.slice(41)])));
    await assert.rejects(buildArchive(sample([file]),async()=>new Blob([])));
});
test('old guest and account JSON restore with original bytes and metadata',async()=>{
    const file=new Blob([jpeg],{type:'image/jpeg'});
    const data=sample([file]);
    for(const format of ['travel-memory-guest-v1','travel-memory-backup-v1']){
        const legacy={...data,format,photos:[{...data.photos[0],base64:jpeg.toString('base64')}]};
        const backup=await readArchive(new Blob([JSON.stringify(legacy)]));
        assert.ok(jpeg.equals(Buffer.from(await backup.files[0].arrayBuffer())));
        assert.equal(backup.index.photos[0].caption,'淺草寺');
        await assert.rejects(readArchive(new Blob([JSON.stringify({...data,format})])));
    }
});

const solo={id:'solo',trip_id:'',country:'日本',city:'京都',name:'京都',lat:35.0116,lng:135.7681,date:'2026-01-12'};
const linked={...solo,id:'linked',trip_id:tokyoTrip.id,date:tokyoTrip.start_date};
const noPhotos=async()=>{throw Error('unexpected photo');};

test('standalone footprints can be the only guest backup data and retry safely',async()=>{
    const source={...emptyData,places:[solo,{...solo,id:'second',date:'2026-02-01'}]};
    const backup=await readArchive(await buildArchive(source,noPhotos));
    const guest={data:structuredClone(emptyData),files:{}};
    assert.ok(addGuestBackup(guest,backup));
    assert.equal(guest.data.trips.length,0);
    assert.deepEqual(guest.data.places.map(p=>({...p,id:''})),source.places.map(p=>({...p,id:''})));
    const ids=guest.data.places.map(p=>p.id);
    assert.notEqual(ids[0],ids[1]);
    assert.ok(!addGuestBackup(guest,backup));
    guest.data.places.pop();
    assert.ok(!addGuestBackup(guest,backup));
    guest.data.places.length=0;
    assert.ok(addGuestBackup(guest,backup));
    assert.ok(guest.data.places.every(p=>!ids.includes(p.id)));
});

test('mixed guest backups relink only trip footprints and reject broken references',async()=>{
    const source={...sample([]),places:[solo,linked]};
    const archive=await readArchive(await buildArchive(source,noPhotos));
    const guest={data:structuredClone(emptyData),files:{}};
    assert.ok(addGuestBackup(guest,archive));
    const restored=guest.data.trips[0].id;
    assert.notEqual(restored,tokyoTrip.id);
    assert.deepEqual(guest.data.places.map(p=>p.trip_id),['',restored]);
    guest.data.trips.length=0;
    guest.data.places.splice(1);
    guest.data.itinerary.length=0;
    assert.ok(!addGuestBackup(guest,archive));
    await assert.rejects(buildArchive({...source,places:[{...linked,trip_id:'missing'}]},noPhotos));
    await assert.rejects(buildArchive({...source,places:[solo,{...linked,id:solo.id}]},noPhotos));
    await assert.rejects(buildArchive({...source,itinerary:[{...tokyoStops[0],trip_id:''}]},noPhotos));
    const legacy={...sample([]),places:[linked],format:'travel-memory-guest-v1'};
    const old=await readArchive(new Blob([JSON.stringify(legacy)]));
    assert.deepEqual(old.index.places,[linked]);
});

// Bind the real route to a local test database and an in-memory object store.
let sql:DatabaseSync;
const objects=new Map<string,ArrayBuffer>();
export const db=()=>({
    prepare:(query:string)=>({bind:(...args:SQLInputValue[])=>({
        first:()=>sql.prepare(query).get(...args),run:()=>sql.prepare(query).run(...args),
    })}),
    batch:(statements:{run:()=>unknown}[])=>statements.map(s=>s.run()),
});
export const bucket=()=>({
    put:(key:string,bytes:ArrayBuffer)=>objects.set(key,bytes),
    list:({prefix}:{prefix:string})=>({objects:[...objects].filter(([key])=>key.startsWith(prefix))
        .map(([key,bytes])=>({key,uploaded:new Date(),size:bytes.byteLength}))}),
});
let owner='test-owner';
export const identity=()=>({userId:owner});
export const checkOrigin=()=>{};
export class ApiError extends Error {
    status:number;
    constructor(status:number,message:string){super(message);this.status=status;}
}
export const failure=(e:Error)=>{if(e instanceof ApiError)return Response.json({error:e.message},{status:e.status});throw e;};
export function guestSnapshot(){throw Error('Guest storage unexpected');}
export function updateGuest(){throw Error('Guest storage unexpected');}

test('account restore only commits once all files arrive and retries skip uploaded files',{
    skip: !modules.registerHooks && 'Module hooks require Node 22.15 or later',
},async t=>{
    sql=new DatabaseSync(':memory:');
    t.after(()=>{sql.close();objects.clear();});
    for(const path of readdirSync(new URL('../drizzle/',import.meta.url)).filter(p=>p.endsWith('.sql')).sort())
        sql.exec(readFileSync(new URL('../drizzle/'+path,import.meta.url),'utf8'));
    sql.exec("INSERT INTO users(id,email,display_name,password_hash,password_salt,password_iterations,created_at) VALUES('test-owner','test@example.invalid','Test','','',1,'2026-01-01')");
    const hooks=modules.registerHooks({resolve(specifier,context,next){
        if(specifier==='./server'||specifier.endsWith('/lib/server')||specifier==='./guest') return {url:import.meta.url,shortCircuit:true};
        if(specifier.endsWith('/lib/backup')||specifier.endsWith('/lib/write-limits'))return next(specifier+'.ts',context);
        return next(specifier,context);
    }});
    t.after(()=>hooks.deregister());
    const {POST,PUT}=await import('../app/api/backup/route.ts');
    const {restoreFullBackup,selectTrip}=await import('../lib/backup-client.ts');
    const files=Array.from({length:5},(_,i)=>photoOfSize(5*1024*1024,65+i));
    const archive=new File([await buildArchive(sample(files),async p=>files[Number(p.id)])],'test.tmbackup');
    let fail=true;
    t.mock.method(globalThis,'fetch',async (path:string,init:RequestInit)=>{
        assert.ok(path.startsWith('/api/backup'));
        const req=new Request('https://test.invalid'+path,init);
        if(req.method==='POST')return POST(req);
        if(fail&&objects.size===2) throw Error('Offline');
        assert.ok(init.body instanceof Blob);
        req.headers.set('Content-Length',String(init.body.size));
        return PUT(req);
    });
    await assert.rejects(restoreFullBackup(archive,false),/Offline/);
    assert.equal(sql.prepare('SELECT * FROM trips').all().length,0);
    assert.equal(objects.size,2);
    fail=false;
    let sent=0;
    const result=await restoreFullBackup(archive,false,()=>{sent++;});
    assert.equal(result.trips,1);
    assert.equal(sent,3);
    assert.ok((await restoreFullBackup(archive,false)).duplicate);
    assert.equal(sql.prepare('SELECT * FROM trips').all().length,1);
    const photos=sql.prepare('SELECT * FROM photos ORDER BY filename').all();
    assert.equal(photos.length,5);
    for(const [index,row] of photos.entries()) {
        assert.equal(sql.prepare('SELECT title FROM itinerary WHERE id=?').get(row.stop_id)!.title,tokyoStops[0].title);
        assert.equal(row.caption,'淺草寺');
        assert.ok(Buffer.from(objects.get(String(row.object_key))!).equals(Buffer.from(await files[index].arrayBuffer())));
    }

    // Deleting all copies releases the duplicate guard, including after an interrupted retry.
    const originalId=sql.prepare('SELECT id FROM trips').get()!.id;
    sql.exec('DELETE FROM trips');
    objects.clear();
    assert.equal((await restoreFullBackup(archive,false)).trips,1);
    assert.notEqual(sql.prepare('SELECT id FROM trips').get()!.id,originalId);
    assert.ok((await restoreFullBackup(archive,false)).duplicate);

    // These two digests were computed with the 0.3.2 backupSchema at c6fae7b.
    const legacy={
        ...emptyData,exported_at:'2026-10-01',
        trips:[{id:'t1',title:'Demo',country:'Japan',city:'Tokyo',start_date:'2026-01-01',end_date:'2026-01-02',created_at:'2026-01-01',description:''}],
        photos:[{id:'p1',trip_id:'t1',filename:'a.jpg',content_type:'image/jpeg',size:jpeg.length,date:'2026-01-01',city:'Tokyo',lat:null,lng:null,source:'EXIF',caption:'Photo',base64:jpeg.toString('base64')}],
    };
    for(const [format,digest] of [
        ['travel-memory-backup-v1','c2be25da5ee61e311a2786558b2ae24dbc046c616b92782b392468d58c65e6d5'],
        ['travel-memory-guest-v1','1c5c2a1d5be1e562b1744e0369b8a3a8fbc3d56afe676e431629c3e4f47a18c3'],
    ]) {
        sql.prepare('INSERT INTO backup_restores(user_id,digest) VALUES(?,?)').run('test-owner',digest);
        const file=new File([JSON.stringify({...legacy,format})],'old.json');
        assert.ok((await restoreFullBackup(file,false)).duplicate);
    }
    assert.equal(sql.prepare('SELECT * FROM trips').all().length,1);
    assert.equal(objects.size,5);

    await t.test('full account archives restore linked and standalone places, single-trip exports exclude other places',async()=>{
        const data={...sample([]),places:[linked,solo]};
        assert.deepEqual(selectTrip(data,tokyoTrip.id).places,[linked]);
        assert.deepEqual(selectTrip(data).places,[linked,solo]);
        const file=new File([await buildArchive(data,noPhotos)],'mixed.tmbackup');
        const summary=await restoreFullBackup(file,false);
        assert.equal(summary.trips,1);
        assert.equal(summary.standalonePlaces,1);
        const attached=sql.prepare('SELECT * FROM places').get()!;
        assert.notEqual(attached.trip_id,tokyoTrip.id);
        assert.equal(sql.prepare('SELECT user_id FROM trips WHERE id=?').get(attached.trip_id)!.user_id,owner);
        const detached=sql.prepare('SELECT * FROM standalone_places').get()!;
        assert.equal(detached.user_id,owner);
        assert.notEqual(detached.id,solo.id);
        assert.equal(detached.city,solo.city);
        sql.prepare('DELETE FROM trips WHERE id=?').run(attached.trip_id);
        assert.ok((await restoreFullBackup(file,false)).duplicate);
        assert.equal(sql.prepare('SELECT id FROM standalone_places').all().length,1);
    });

    await t.test('footprint-only account restore assigns the authenticated owner, ignores injected IDs and scopes retries',async()=>{
        sql.exec("INSERT INTO users(id,email,display_name,password_hash,password_salt,password_iterations,created_at) VALUES('second-owner','second@example.invalid','Test','','',1,'2026-01-01')");
        const payload={...emptyData,format:'travel-memory-backup-v2',places:[{...solo,user_id:'test-owner'}]};
        const restore=async()=>await POST(new Request('https://test.invalid/api/backup',{method:'POST',body:JSON.stringify(payload)}));
        const file=new File([await buildArchive({...emptyData,places:[solo]},noPhotos)],'places.tmbackup');
        const first=await restoreFullBackup(file,false);
        assert.equal(first.trips,0);
        assert.equal(first.standalonePlaces,1);
        assert.ok((await restoreFullBackup(file,false)).duplicate);
        owner='second-owner';
        try {
            const res=await restore();
            assert.equal(res.status,200);
            assert.deepEqual(await res.json(),{ok:true,trips:0,standalonePlaces:1});
            const row=sql.prepare('SELECT id FROM standalone_places WHERE user_id=?').get(owner)!;
            assert.notEqual(row.id,solo.id);
            assert.ok((await restoreFullBackup(file,false)).duplicate);
            sql.prepare('DELETE FROM standalone_places WHERE user_id=?').run(owner);
            assert.equal((await restoreFullBackup(file,false)).standalonePlaces,1);
            assert.notEqual(sql.prepare('SELECT id FROM standalone_places WHERE user_id=?').get(owner)!.id,row.id);
            assert.equal(sql.prepare('SELECT id FROM trips WHERE user_id=?').all(owner).length,0);
        } finally {owner='test-owner';}
        assert.ok((await restoreFullBackup(file,false)).duplicate);
        assert.equal(sql.prepare('SELECT id FROM standalone_places WHERE user_id=?').all(owner).length,2);
    });
});

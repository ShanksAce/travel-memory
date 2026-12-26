import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as modules from 'node:module';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { importGuestRecords, type ConfirmGuestCopy } from '../lib/guest-import.ts';
import type { GuestState } from '../lib/guest.ts';
import { emptyData } from '../lib/model.ts';
import { photoNeedsReview } from '../lib/timeline.ts';
import { tokyoTrip, tokyoStops } from '../lib/tokyo-demo.ts';

// Use the real action, data and upload handlers with in-memory SQLite and no network.
let sql: DatabaseSync;
const blobs = new Map<string, ArrayBuffer>();
export const bucket = () => ({
    list: () => ({objects:[...blobs].map(([key,bytes])=>({key,size:bytes.byteLength,uploaded:new Date()}))}),
    put: (key: string, bytes: ArrayBuffer) => blobs.set(key, bytes),
    delete: (key: string) => blobs.delete(key),
});
export const identity = () => ({userId: 'fixture'});
export const checkOrigin = () => {};
export const parse = () => ({DateTimeOriginal:new Date('2026-11-18T09:00:00Z'),latitude:35.4437,longitude:139.638});
export const ownTrip = (id: string) => sql.prepare('SELECT * FROM trips WHERE id=? AND user_id=?').get(id, 'fixture');
export class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) { super(message); this.status = status; }
}
export function failure(error: unknown) {
    if (error instanceof ApiError) return Response.json({error: error.message}, {status:error.status});
    throw error;
}
export const db = () => ({
    prepare(query: string) {
        const statement = sql.prepare(query);
        return { bind: (...args: SQLInputValue[]) => ({
            first: () => statement.get(...args),
            run: () => ({meta: statement.run(...args)}),
            all: () => ({results: statement.all(...args)}),
        }) };
    },
    batch: (list: {all():unknown}[]) => list.map(s => s.all()),
});
async function setup(t: TestContext) {
    sql = new DatabaseSync(':memory:');
    blobs.clear();
    const migrations = new URL('../drizzle/', import.meta.url);
    for (const file of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort())
        sql.exec(readFileSync(new URL(file, migrations),'utf8'));
    const hooks = modules.registerHooks({resolve(specifier, context, next) {
        if (specifier==='./server' || specifier.endsWith('/lib/server') || specifier === 'exifr') return {url:import.meta.url,shortCircuit:true};
        if (specifier.startsWith('../../../lib/') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
        return next(specifier, context);
    }});
    t.after(() => { hooks.deregister(); sql.close(); });
    const { POST } = await import('../app/api/actions/route.ts');
    const { POST: upload } = await import('../app/api/photos/route.ts');
    const { GET } = await import('../app/api/data/route.ts');
    const data = structuredClone(emptyData);
    data.trips.push(structuredClone(tokyoTrip));
    data.diaries.push({id:'entry',trip_id:tokyoTrip.id,title:'Day 1',body:'Before',date:tokyoTrip.start_date,mood:'開心'});
    data.itinerary.push(structuredClone(tokyoStops[0]));
    const journal: GuestState = {data, files:{}};
    const cache = new Map<string,string>();
    const storage = {
        getItem: (key:string) => cache.get(key) ?? null,
        setItem: (key:string,value:string) => cache.set(key,value),
        removeItem: (key:string) => cache.delete(key),
    };
    const step: { before(name:string):void; after(name:string):void } = { before() {}, after() {} };
    const account = async () => (await GET()).json() as Promise<typeof data>;
    const run = (confirm?:ConfirmGuestCopy) => importGuestRecords('guest@example.invalid',
        async () => structuredClone(journal), async fn => Object.assign(journal,fn(journal)), storage,
        async (url,options) => {
            const name = url === '/api/data' ? 'verify' : url === '/api/photos' ? 'photo' : JSON.parse(String(options?.body)).entity;
            step.before(name);
            const req = new Request('https://test.invalid' + url, options);
            if(req.body) req.headers.set('content-length',String((await req.clone().arrayBuffer()).byteLength));
            const result = await (url === '/api/data' ? GET() : url === '/api/photos' ? upload(req) : POST(req));
            step.after(name);
            return result;
        }, confirm);
    return {run, journal, step, account, cache};
}

const opts = {skip: !modules.registerHooks && 'Module hooks require Node 22.15+'};
test('Guest retry replays edits without duplicating a row whose response was lost', opts, async t => {
    const {run,journal,account,step} = await setup(t);
    step.after = name => { if(name === 'itinerary') throw Error('lost response'); };
    await assert.rejects(run());
    journal.data.trips[0].title = 'Changed';
    journal.data.diaries[0].body = 'After';
    journal.data.itinerary[0].note = 'New note';
    step.after = () => {};
    assert.equal(await run(),1);
    assert.equal(await run(),0);
    const result = await account();
    assert.deepEqual(result.trips.map(t=>t.title),['Changed']);
    assert.deepEqual(result.diaries.map(d=>d.body),['After']);
    assert.deepEqual(result.itinerary.map(i=>i.note),['New note']);
    assert.equal(journal.data.trips.length,0);
});
test('Concurrent account edits abort stale writes and can be kept alongside a guest copy', opts, async t => {
    const {run,journal,step,account} = await setup(t);
    step.before = name => { if(name === 'itinerary') throw Error('disconnected'); };
    await assert.rejects(run());
    journal.data.diaries[0].body = 'Guest';
    step.before = name => { if(name === 'diary') sql.exec("UPDATE diaries SET body='Account'"); };
    await assert.rejects(run(), /帳號資料已變更/);
    step.before = () => {};
    await assert.rejects(run(()=>false), /匯入已暫停/);
    assert.equal(journal.data.diaries[0].body,'Guest');
    await run(()=>true);
    assert.deepEqual((await account()).diaries.map(d=>d.body).sort(),['Account','Guest']);
});
test('Verification failure and new edits during upload both keep the guest journal intact', opts, async t => {
    const {run,journal,step,account} = await setup(t);
    step.before = name => { if(name === 'verify') throw Error('no readback'); };
    await assert.rejects(run());
    assert.equal(journal.data.diaries.length,1);
    step.before = name => {
        if(name === 'verify') { journal.revision = 'other-tab'; journal.data.diaries[0].body = 'Parallel'; }
    };
    await assert.rejects(run(), /其他分頁/);
    assert.equal(journal.data.diaries[0].body,'Parallel');
    step.before = () => {};
    await run();
    assert.deepEqual((await account()).diaries.map(d=>d.body),['Parallel']);
});
test('Changed legacy ID-only mappings never silently overwrite or discard content', opts, async t => {
    const {run,journal,step,account,cache} = await setup(t);
    step.before = name => { if(name === 'itinerary') throw Error('disconnected'); };
    await assert.rejects(run());
    const original = await account();
    cache.set('travel-guest-import-guest@example.invalid',JSON.stringify({
        [tokyoTrip.id]:original.trips[0].id, entry:original.diaries[0].id,
    }));
    journal.data.diaries[0].body = 'New';
    await assert.rejects(run(),/匯入已暫停/);
    assert.equal((await account()).diaries[0].body,'Before');
    assert.equal(journal.data.diaries[0].body,'New');
});
for (const legacy of [false, true]) test('Deleting an uploaded entry prompts only for its trip on retry (' +
    (legacy ? 'legacy IDs' : 'current IDs') + ')', opts, async t => {
    const {run,journal,step,account,cache} = await setup(t);
    journal.data.trips.unshift({...tokyoTrip,id:'other',title:'Other'});
    step.before = name => { if(name === 'itinerary') throw Error('disconnected'); };
    await assert.rejects(run());
    step.before = () => {};
    const original = await account();
    const diary = original.diaries[0];
    if (legacy) cache.set('travel-guest-import-guest@example.invalid',JSON.stringify({
        other:original.trips.find(trip=>trip.title==='Other')!.id,
        [tokyoTrip.id]:diary.trip_id, entry:diary.id,
    }));
    journal.data.diaries = [];
    const asked: string[] = [];
    await assert.rejects(run(title=>{asked.push(title);return false;}), /匯入已暫停/);
    assert.equal(journal.data.trips.length,2);
    assert.equal(await run(title=>{asked.push(title);return true;}),2);
    assert.deepEqual(asked,[tokyoTrip.title,tokyoTrip.title]);
    const result = await account();
    assert.deepEqual(result.diaries,[diary]);
    assert.equal(result.trips.length,3);
    assert.equal(result.trips.filter(trip=>trip.title==='Other').length,1);
    assert.notEqual(result.itinerary[0].trip_id,diary.trip_id);
    assert.equal(journal.data.trips.length,0);
});
test('A guest deletion after an upload that never committed needs no additional copy', opts, async t => {
    const {run,journal,step,account} = await setup(t);
    step.before = name => { if(name === 'diary') throw Error('disconnected'); };
    await assert.rejects(run());
    step.before = () => {};
    journal.data.diaries = [];
    assert.equal(await run(),1);
    assert.equal((await account()).trips.length,1);
});
test('Photo metadata is written on upload and retries do not upload a second file', opts, async t => {
    const {run,journal,step,account} = await setup(t);
    const photo = readFileSync(new URL('fixtures/tokyo-exif.jpg',import.meta.url));
    journal.data.diaries[0].stop_id=journal.data.itinerary[0].id;
    journal.data.itinerary[0].sort_order=1;
    journal.files.image = new Blob([new Uint8Array(photo)], {type:'image/jpeg'});
    journal.data.photos.push({
        id:'image',stop_id:journal.data.itinerary[0].id,trip_id:tokyoTrip.id,filename:'image.jpg',size:photo.length,content_type:'image/jpeg',
        date:tokyoTrip.end_date,city:'橫濱',country:'日本',region:'神奈川',lat:35.4437,lng:139.638,caption:'My photo',source:'旅行日期／旅行地點',
    });
    step.after = name => { if(name === 'photo') throw Error('lost response'); };
    await assert.rejects(run());
    const imported = (await account()).photos[0];
    const saved=await account();
    assert.equal(saved.itinerary[0].sort_order,1);
    assert.equal(imported.stop_id,saved.itinerary[0].id);
    assert.equal(saved.diaries[0].stop_id,imported.stop_id);
    assert.equal(imported.caption,'My photo');
    assert.equal(imported.date,tokyoTrip.end_date);
    assert.equal(imported.source,'旅行日期／旅行地點');
    assert.ok(photoNeedsReview(imported,tokyoTrip));
    journal.data.photos[0].caption = 'Revised';
    step.after = () => {};
    await run();
    assert.equal(blobs.size,1);
    assert.deepEqual((await account()).photos.map(p=>[p.caption,p.city,p.region]),[['Revised','橫濱','神奈川']]);
});

import { fetch } from './local-http.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const base = process.env.TEST_BASE_URL;
assert.equal(base, 'http://127.0.0.1:8791');
assert.ok(process.env.TRAVEL_TEST_STATE);
let checks = 0;
async function request(cookie, path, body, status = 200, options = {}) {
    const headers = {Cookie:cookie, Origin:base, ...options.headers};
    const method = options.method ?? (body === undefined ? 'GET' : 'POST');
    if (body !== undefined && !(body instanceof FormData) && !Buffer.isBuffer(body)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
    }
    const response = await fetch(base + '/api/' + path, {method,headers,body});
    // Finish the entire response before opening the next Windows test socket.
    // Some callers only assert the status. Keep a readable copy for content checks.
    await response.clone().arrayBuffer();
    assert.equal(response.status, status, method+' '+path+' expected '+status+' got '+response.status);
    checks++;
    return response;
}
async function login(name) {
    const response = await request('', 'auth/login', {email:name+'@travel-memory.test', password:'integration-test-password'});
    return response.headers.getSetCookie()[0].split(';')[0];
}
const data = async cookie => (await request(cookie,'data')).json();
const save = async (cookie,entity,fields,trip_id) =>
    (await (await request(cookie,'actions',{action:'save',entity,data:fields,trip_id})).json()).id;
const a = await login('integration'), b = await login('b'), device = await login('integration');
assert.notEqual(a,device);
const day = '2026-01-01';
const trip = {country:'日本',city:'東京',start_date:day,end_date:day};
const seed = {action:'seed',data:{start:day,copyId:crypto.randomUUID()}};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXuoAAAAASUVORK5CYII=','base64');
function upload(id) {
    const form = new FormData();
    form.set('trip_id',id);
    form.set('file',new Blob([png],{type:'image/png'}),'test.png');
    return form;
}
const ids = new Map();
for (const [cookie,title] of [[a,'Alpha'],[b,'Beta']]) {
    const id = await save(cookie,'trip',{...trip,title});
    ids.set(cookie,id);
    await save(cookie,'diary',{date:day,title,body:title,mood:'開心'},id);
    await save(cookie,'itinerary',{date:day,title,time:'12:00',category:'交通',cost:0},id);
    await save(cookie,'place',{date:day,name:title,country:'日本',city:'東京',lat:35,lng:139},id);
    await save(cookie,'task',{title,done:0},id);
    await request(cookie,'photos',upload(id));
    await request(cookie,'actions',seed);
}
assert.deepEqual(await data(device),await data(a));
const durations={"tokyo":[5,18],"tainan":[2,8],"hongkong":[4,13],"kl":[4,12],"seoul":[3,10],"sf":[4,11],"la":[6,15],"nyc":[7,19],"reyk":[10,32],"paris":[5,14],"london":[6,16],"bcn":[4,11],"rome":[5,14],"beijing":[5,14],"sanya":[5,13],"sh":[4,11],"gz":[3,8],"cairo":[5,14],"rio":[5,13],"syd":[5,15],"aq":[11,22]};
for(const [city,[days,count]] of Object.entries(durations)) {
    const payload={action:'seed',data:{city,start:day,copyId:crypto.randomUUID()}};
    const create=async()=> (await (await request(a,'actions',payload)).json()).id;
    const id=await create();
    assert.equal(await create(),id);
    const saved=await data(device);
    const stops=saved.itinerary.filter(s=>s.trip_id===id);
    const original=['tokyo','tainan','hongkong','kl','seoul'].includes(city);
    assert.equal(stops.length,count);
    assert.equal(new Set(stops.map(s=>s.date)).size,days);
    assert.equal(saved.trips.find(t=>t.id===id).end_date,'2026-01-'+String(days).padStart(2,'0'));
    const pics=saved.photos.filter(p=>p.trip_id===id);
    assert.ok(original ? pics.length>=3 : pics.length===0);
    for(const pic of pics){
        assert.ok(stops.some(s=>s.id===pic.stop_id));
        const response=await request(a,'photos/'+pic.id);
        assert.equal((await response.arrayBuffer()).byteLength,pic.size);
        await request(b,'photos/'+pic.id,undefined,404);
    }
    assert.equal(saved.tasks.filter(t=>t.trip_id===id).length,city==='kl'?4:original?0:2);
    await request(a,'actions',{action:'delete',entity:'trip',id});
    assert.ok(!(await data(a)).trips.some(t=>t.id===id));
    if(pics.length) await request(a,'photos/'+pics[0].id,undefined,404);
}
for (const [owner,other] of [[a,b],[b,a]]) {
    const id = ids.get(owner), own = ids.get(other);
    const before = await data(owner), separate = await data(other);
    assert.equal(before.itinerary.filter(x=>x.trip_id.startsWith('tokyo-')).length,18);
    assert.ok(!JSON.stringify(separate).includes(id));
    const reorder={action:'reorder',entity:'itinerary',trip_id:id,data:{date:day,original:['a','b'],order:['b','a']}};
    await request(other,'actions',reorder,404);
    await request('','actions',reorder,401);
    const snapshot = {format:'travel-memory-backup-v1',trips:before.trips.filter(x=>x.id===id)};
    for (const [table,entity] of Object.entries({diaries:'diary',itinerary:'itinerary',places:'place',tasks:'task',photos:'photo'})) {
        snapshot[table] = before[table].filter(x=>x.trip_id===id);
        const row = snapshot[table][0];
        assert.ok(!JSON.stringify(separate).includes(row.id));
        for (const action of ['save','delete']) {
            for (const trip_id of [id,own])
                await request(other,'actions',{action,entity,id:row.id,trip_id,data:row},404);
        }
    }
    for (const action of ['save','delete'])
        await request(other,'actions',{action,entity:'trip',id,data:{...trip,title:'changed'}},404);
    await request(other,'actions',{action:'save',entity:'task',trip_id:id,import_id:crypto.randomUUID(),data:{done:0,title:'import'}},404);
    await request(other,'photos',upload(id),404);
    const photo = snapshot.photos[0], path = 'photos/'+photo.id;
    assert.ok(!('object_key' in photo));
    await request(other,path,undefined,404);
    await request('',path,undefined,401);
    assert.deepEqual(Buffer.from(await (await request(owner,path)).arrayBuffer()),png);
    assert.deepEqual(await data(owner),before);
    const hash = createHash('sha256').update(png).digest('hex');
    const archive = {...snapshot,format:'travel-memory-backup-v2',photos:[{...photo,sha256:hash}]};
    const prepare = async session => (await request(session,'backup?phase=prepare',archive)).json();
    const {digest,missing} = await prepare(owner);
    assert.deepEqual(missing,[0]);
    const url = base+'/api/backup?digest='+digest+'&index=0&hash='+hash;
    for (const session of ['',owner,owner]) {
        const result = await fetch(url,{method:'PUT',headers:{Origin:base,Cookie:session},body:png});
        await result.arrayBuffer();
        assert.equal(result.status,session ? 200 : 401);
        checks++;
    }
    assert.deepEqual((await prepare(owner)).missing,[]);
    assert.deepEqual((await prepare(other)).missing,[0]);
    await request(other,'backup',archive,400);
    await request(owner,'backup',archive);
    assert.equal((await (await request(owner,'backup',archive)).json()).duplicate,true);
    const foreign=snapshot.itinerary[0].id;
    await request(other,'actions',{action:'save',entity:'diary',trip_id:own,data:{stop_id:foreign,title:'No',body:'No',mood:'開心',date:day}},404);
    const invalid=upload(own);
    invalid.set('stop_id',foreign);
    await request(other,'photos',invalid,404);
    photo.base64 = png.toString('base64');
    await request(owner,'backup',snapshot);
    assert.deepEqual(await data(other),separate);
}
// Use B for the extra writes so the template sweep and its retries stay within A's limits.
{
    const before = await data(b), untouched = await data(a);
    const linked = before.places.find(p => p.trip_id === ids.get(b));
    assert.ok(linked);
    const fields = {name:'舊足跡',country:'法國',city:'巴黎',date:'2018-05-01',lat:48.85,lng:2.35};
    const id = crypto.randomUUID();
    const create = {action:'save',entity:'place',import_id:id,data:fields};
    // A second tab switched the cookie to A while the first still displays fixture B.
    const headers = {'X-Travel-User':'fixture-b'};
    const stale = async (path,body,method,extra) => {
        const response = await request(a,path,body,409,{method,headers:{...headers,...extra}});
        assert.deepEqual(await response.json(),{error:'帳號已切換，請重新整理頁面。'});
    };
    await request('','data',undefined,401,{headers});
    await request('','actions',create,401,{headers});
    assert.deepEqual(await (await request(b,'data',undefined,200,{headers})).json(),before);
    await stale('data');
    await stale('actions',{action:'save',entity:'place',trip_id:'',data:fields});
    await stale('actions',create,'POST',{'X-Travel-Import':'1'});
    await stale('account',{action:'name',name:'Stale tab'});
    await stale('account/avatar',undefined,'DELETE');
    await stale('photos',upload(ids.get(a)));
    await stale('photos/'+untouched.photos.find(p=>p.trip_id===ids.get(a)).id);
    const hash = createHash('sha256').update(png).digest('hex');
    await stale('backup?digest='+hash+'&index=0&hash='+hash,png,'PUT');
    assert.equal((await (await request(b,'actions',create,200,{headers})).json()).id,id);
    assert.equal((await (await request(b,'actions',{...create,trip_id:''})).json()).id,id);
    await request(a,'actions',create,409);
    await request(b,'actions',{...create,trip_id:ids.get(b),data:{...fields,date:day}},409);
    await request(b,'actions',{...create,import_id:linked.id},409);
    const changed = {...fields,date:'2018-05-02'};
    const edit = {action:'save',entity:'place',id,trip_id:'',data:changed,if_unchanged:fields};
    await request(b,'actions',edit);
    await request(b,'actions',{...edit,data:fields},409);
    for (const action of ['save','delete']) {
        const attempt = {action,entity:'place',id,trip_id:'',data:{...fields,date:day}};
        await request('','actions',attempt,401);
        await request(a,'actions',attempt,404);
        await request(b,'actions',{...attempt,trip_id:ids.get(b)},404);
        await request(b,'actions',{...attempt,id:linked.id},404);
    }
    const extra = await save(b,'trip',{...trip,title:'Temporary trip'});
    await request(b,'actions',{action:'delete',entity:'trip',id:extra});
    const rows = (await data(b)).places;
    const visit = {id,trip_id:'',...changed};
    assert.deepEqual(rows.filter(p=>p.id===id),[visit]);
    assert.deepEqual(rows.find(p=>p.id===linked.id),linked);
    const archive = {format:'travel-memory-backup-v2',trips:[],places:[visit],diaries:[],itinerary:[],tasks:[],photos:[]};
    const remove = id => request(b,'actions',{action:'delete',entity:'place',id,trip_id:''});
    await remove(id);
    assert.deepEqual(await data(b),before);
    await stale('backup?phase=prepare',archive);
    await stale('backup',archive);
    assert.deepEqual(await data(a),untouched);
    console.log('PASS stale account guard on data, actions, import, account, photos and backup');
    const restore = async()=> (await request(b,'backup',archive)).json();
    assert.deepEqual((await (await request(b,'backup?phase=prepare',archive)).json()).missing,[]);
    for (let pass=0;pass<2;pass++) {
        // A live copy blocks retries. Deleting the last restored standalone visit permits recovery.
        assert.deepEqual(await restore(),{ok:true,trips:0,standalonePlaces:1});
        assert.equal((await restore()).duplicate,true);
        const restored = await data(b);
        assert.deepEqual(restored.trips,before.trips);
        const copies = restored.places.filter(p=>p.trip_id==='');
        assert.equal(copies.length,1);
        assert.notEqual(copies[0].id,id);
        assert.deepEqual(copies[0],{...visit,id:copies[0].id});
        await remove(copies[0].id);
    }
    assert.deepEqual(await data(b),before);
    assert.deepEqual(await data(device),untouched);
    console.log('PASS standalone place CRUD, isolation, import conflicts and standalone-only restore retries');
}
for (const path of ['actions','backup','photos','account','account/avatar','transit'])
    await request('',path,{},401);
await request(a,'account/avatar',upload(ids.get(a)));
await request(b,'account/avatar',undefined,404);
await request(device,'account/avatar');
const crossSite = await fetch(base+'/signout-with-chatgpt',{headers:{Cookie:device,'Sec-Fetch-Site':'cross-site'},redirect:'manual'});
await crossSite.arrayBuffer();
assert.equal(crossSite.status,403);
assert.equal(crossSite.headers.has('set-cookie'),false);
checks++;
await data(device);
const signout = await fetch(base+'/signout-with-chatgpt?return_to=/',{headers:{Cookie:device},redirect:'manual'});
await signout.arrayBuffer();
assert.equal(signout.status,303);
checks++;
await request(device,'data',undefined,401);
await data(a);
// A's avatar budget is independent from B and cannot be reset by a new session.
// The preceding account suite also uploaded and deleted one avatar.
for (let i=3;i<12;i++) await request(a,'account/avatar',upload(ids.get(a)));
await request(a,'account/avatar',upload(ids.get(a)),429);
await request(b,'account/avatar',upload(ids.get(b)));
const refused = await fetch(base+'/api/auth/logout',{method:'POST',headers:{Cookie:a,Origin:'https://example.invalid'}});
await refused.arrayBuffer();
assert.equal(refused.status,403);
assert.equal(refused.headers.has('set-cookie'),false);
checks++;
await data(a);
await request(a,'auth/logout',{});
await request(a,'data',undefined,401);
await data(b);
console.log('PASS isolation',checks,'HTTP status checks plus content assertions');

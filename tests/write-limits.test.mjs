import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../drizzle/0006_write_limits.sql',import.meta.url),'utf8'));
sqlite.exec('CREATE TABLE photos(object_key TEXT)');
export const db = () => ({prepare:sql=>({bind:(...args)=>({
    first:()=>sqlite.prepare(sql).get(...args),
    run:async()=>sqlite.prepare(sql).run(...args),
    all:()=>({results:sqlite.prepare(sql).all(...args)}),
})})});
export class ApiError extends Error {
    constructor(status,message) { super(message); this.status=status; }
}
let objects=[];
export const bucket = () => ({
    list:({prefix,cursor})=>{
        const own=objects.filter(o=>o.key.startsWith(prefix));
        const offset=Number(cursor||0);
        return {objects:own.slice(offset,offset+500),truncated:own.length>offset+500,cursor:String(offset+500)};
    },
    delete:keys=>{objects=objects.filter(o=>!keys.includes(o.key));},
});
const hook=registerHooks({resolve(id,context,next){
    if(id==='./server') return {url:import.meta.url,shortCircuit:true};
    return next(id,context);
}});
let throttle,mediaLease,checkSpace;
test.before(async()=>{
    ({throttle,mediaLease,checkSpace}=await import('../lib/write-limits.ts'));
    hook.deregister();
});

test('Atomic rate windows isolate users and recover on expiry',async()=>{
    const attempts=await Promise.allSettled(Array.from({length:61},()=>throttle('test:a',60)));
    assert.equal(attempts.filter(a=>a.status==='fulfilled').length,60);
    assert.equal(attempts.at(-1).reason.status,429);
    await throttle('test:b',60);
    sqlite.exec("UPDATE write_limits SET expires=0 WHERE scope='test:a'");
    await throttle('test:a',60);
});
test('Concurrent media lease cannot displace a current writer or release a newer lease',async()=>{
    const release=await mediaLease('a');
    await assert.rejects(mediaLease('a'),{status:409});
    const other=await mediaLease('b');
    await other();
    sqlite.exec("UPDATE write_limits SET expires=0 WHERE scope='lock:a'");
    const latest=await mediaLease('a');
    await release();
    await assert.rejects(mediaLease('a'),{status:409});
    await latest();
});
test('Per-account inventory includes staged files, handles pagination and retries',async()=>{
    objects=[{key:'a/photo',size:256*1024*1024},{key:'b/photo',size:1}];
    await assert.rejects(checkSpace('a',1,1),{status:413});
    await checkSpace('b',1,1);
    await checkSpace('a',256*1024*1024,1,'a/photo');
    objects=Array.from({length:2000},(_,i)=>({key:'a/'+i,size:1}));
    await assert.rejects(checkSpace('a',1,1),{status:413});
    await checkSpace('a',1,1,'a/10');
});
test('Only unreferenced staged backups older than seven days are reclaimed',async()=>{
    const key=i=>'a/backup/'+'a'.repeat(64)+'/'+i+'-'+'b'.repeat(64)+'.png';
    const old=new Date(Date.now()-8*86400000);
    objects=[key(1),key(2),'a/original','b/'+key(3).slice(2),'a/backup/not-a-backup'].map(key=>({key,size:10,uploaded:old}));
    objects.push({key:key(4),size:10,uploaded:new Date()});
    sqlite.prepare('INSERT INTO photos VALUES(?)').run(key(2));
    const keep=objects.slice(1);
    await checkSpace('a',1,1,undefined,true);
    assert.deepEqual(objects,keep);
});

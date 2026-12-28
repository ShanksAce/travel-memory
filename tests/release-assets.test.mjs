// Offline deployment probes. No live Worker, credentials or existing dist required.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {prepareAssets,verifyAssets} from '../scripts/release-assets.mjs';

const origin='http://127.0.0.1:8791';
const sha=body=>createHash('sha256').update(body).digest('hex');
const response=(body,mime)=>new Response(body,{headers:{'Content-Type':mime+';charset=utf-8'}});
function build(hash) {
    const chunk=name=>'_next/static/chunks/'+name+'-'+hash+'.js';
    const css=name=>'_next/static/css/'+name+'.'+hash+'.css';
    const names='framework vinext-navigation language-provider travel-app guest backup-client auth-form settings '+
        'loader-circle page rolldown-runtime createLucideIcon map-pin query stop-search tokyo-preview '+
        'leaflet-src map-renderer map-render map-style map-tiles trip-samples world-map';
    const paths=names.split(' ').map(chunk);
    const worker='_next/static/media/maplibre-gl-csp-worker.'+hash+'.js';
    const entry=chunk('index');
    const files=new Map(paths.map(p=>[p,'// '+p]));
    files.set(entry,'const files='+JSON.stringify([...paths,css('travel-app')])+';');
    files.set(chunk('map-renderer'),'worker(`/'+worker+'`);');
    files.set(chunk('guest'),'import("./full.esm-'+hash+'.js")');
    files.set(chunk('full.esm'),'// optional EXIF');
    files.set(worker,'// worker');
    files.set(css('index'),'body{}');
    files.set(css('travel-app'),'.home{}');
    const html='<link rel="stylesheet" href="/'+css('index')+'"><script src="/'+entry+'"></script>';
    const manifest={version:1,files:[...files].map(([path,body])=>({path,size:Buffer.byteLength(body),sha256:sha(body)}))};
    return {files,entry,worker,html,manifest};
}
const old=build('aBcDeF01'), next=build('aBcDeF02');
async function fresh(t) {
    const client=await mkdtemp(join(tmpdir(),'travel-assets-test-'));
    t.after(()=>rm(client,{recursive:true,force:true}));
    for(const [path,body] of next.files) {
        await mkdir(dirname(join(client,path)),{recursive:true});
        await writeFile(join(client,path),body);
    }
    return client;
}
function serve(version,{html=version.html,manifest=version.manifest,notFound,alter}={}) {
    return async (url,init)=>{
        assert.equal(init.method,'GET');
        assert.equal(init.redirect,'error');
        assert.equal(init.credentials,'omit');
        assert.equal(new URL(url).origin,origin);
        const path=new URL(url).pathname.slice(1);
        if (path==='travel-assets.json') return manifest ? Response.json(manifest) : notFound??new Response(null,{status:404});
        if (!path) return response(html,'text/html');
        assert.ok(old.files.has(path)||next.files.has(path),'Unexpected request: '+path);
        const body=old.files.get(path)??next.files.get(path);
        return alter?.(path,body)??response(body,path.endsWith('.css')?'text/css':'application/javascript');
    };
}
const verify=(phase,fetchImpl)=>verifyAssets({origin,phase,fetchImpl,previousManifest:old.manifest,currentManifest:next.manifest});

test('First adoption follows deployed entry, CSS, dynamic imports and worker; next manifest lists native files only',async t=>{
    const client=await fresh(t);
    const result=await prepareAssets({client,origin,fetchImpl:serve(old,{manifest:null})});
    assert.deepEqual(new Set(result.previous),new Set(old.files.keys()));
    assert.deepEqual(new Set(result.current),new Set(next.files.keys()));
    for (const [path,body] of old.files) assert.equal(await readFile(join(client,path),'utf8'),body);
    assert.deepEqual(JSON.parse(await readFile(join(client,'travel-assets.json'),'utf8')),result.currentManifest);
    assert.equal(result.currentManifest.files.length,next.files.size);
});
test('A first release drains an ordinary 404 and rejects an oversized one',async t=>{
    const client=await fresh(t);
    const prepare=body=>prepareAssets({client,origin,fetchImpl:serve(old,{manifest:null,notFound:new Response(body,{status:404})})});
    await assert.rejects(prepare('x'.repeat(128*1024+1)),/Oversized response/);
    let cancelled=false;
    await prepare(new ReadableStream({
        start(controller){controller.enqueue(new Uint8Array(2000));controller.close();},
        cancel(){cancelled=true;}
    }));
    assert.equal(cancelled,false);
});
test('A published manifest is used directly and both releases verify in either phase',async t=>{
    const client=await fresh(t);
    const {previousManifest}=await prepareAssets({client,origin,fetchImpl:serve(old,{html:''})});
    assert.deepEqual(previousManifest,old.manifest);
    await verify('bridge',serve(old));
    await verify('final',serve(next));
});
test('Reject unsafe origins, traversal, duplicate entries, oversized files and bad hashes before writing',async t=>{
    const client=await fresh(t);
    const prepare=fetchImpl=>prepareAssets({client,origin,fetchImpl});
    await assert.rejects(prepareAssets({client,origin:'http://127.0.0.1:8791@invalid.test',fetchImpl:serve(old)}),/approved/);
    for (const change of [{path:'_next/static/chunks/../../../private.js'}, {path:'_next/static/chunks/%2e%2e-x1234567.js'},
        {path:old.manifest.files[1].path},{size:32*1024*1024},{sha256:'0'.repeat(64)}]) {
        const manifest=structuredClone(old.manifest);
        Object.assign(manifest.files[0],change);
        await assert.rejects(prepare(serve(old,{manifest})),/Invalid asset|Unexpected static|Digest mismatch/);
    }
    for (const prefix of ['chunks/index-','css/index.']) {
        const mixed=next.manifest.files.find(file=>file.path.startsWith('_next/static/'+prefix));
        const manifest={version:1,files:[...old.manifest.files,mixed]};
        await assert.rejects(prepare(serve(old,{manifest})),/Expected one entry/);
    }
    await assert.rejects(prepare(serve(old,{manifest:null,html:'<html></html>'})),/Missing deployed/);
    await assert.rejects(prepare(serve(old,{manifest:null,alter:path=>path===old.worker?new Response(null,{status:404}):null})),/Invalid asset response/);
    await assert.rejects(readFile(join(client,old.entry)),{code:'ENOENT'});
    await assert.rejects(readFile(join(client,'travel-assets.json')),{code:'ENOENT'});
});
test('An existing path with different contents fails closed',async t=>{
    const client=await fresh(t);
    const path=join(client,old.worker);
    await writeFile(path,'different');
    await assert.rejects(prepareAssets({client,origin,fetchImpl:serve(old)}),/collision/);
    assert.equal(await readFile(path,'utf8'),'different');
});
test('Reject the wrong manifest, mixed bootstrap references and unavailable HTML',async()=>{
    await assert.rejects(verify('final',serve(old)),/Unexpected manifest/);
    await assert.rejects(verify('bridge',serve(old,{html:next.html})),/Mixed HTML/);
    await assert.rejects(verify('final',serve(next,{html:next.html+'<link href="/'+old.worker+'">'})),/Mixed HTML/);
    await assert.rejects(verify('final',serve(next,{html:'<html></html>'})),/Missing deployed/);
});
test('Require both generations with matching MIME, status, size and SHA-256',async()=>{
    for(const tamper of [()=>new Response(null,{status:404}),body=>response(body,'text/html'),
        ()=>response('<!doctype html>','text/javascript'),body=>response(body.slice(1),'text/javascript'),
        body=>response(body+'!','text/javascript'),body=>response('x'.repeat(body.length),'text/javascript')]) {
        const alter=(path,body)=>path===old.worker?tamper(body):null;
        await assert.rejects(verify('final',serve(next,{alter})),/Invalid asset|invalid bytes|Digest mismatch|Oversized response/);
    }
    await assert.rejects(verify('bridge',serve(old,{alter:path=>path===next.entry?new Response(null,{status:404}):null})),/Invalid asset/);
});

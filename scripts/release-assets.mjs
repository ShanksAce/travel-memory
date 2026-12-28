// Run once against the fresh client build, before deploying. Only the native
// generation belongs in the public manifest; copied files expire next release.
import {createHash} from 'node:crypto';
import {lstat, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, join, posix} from 'node:path';

const root = '_next/static/';
const limit = 160, maxBytes = 16 * 1024 * 1024;
const allowed = /^_next\/static\/(?:chunks\/[\w.-]+-[\w-]{8}\.js|css\/[\w.-]+\.[\w-]{8}\.css|media\/[\w.-]+\.[\w-]{8}\.(?:js|woff2|png|webp|svg)|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/_(?:build|ssg)Manifest\.js)$/;
const types = {js:['text/javascript','application/javascript'], css:['text/css'], json:['application/json'],
    html:['text/html'], woff2:['font/woff2'], png:['image/png'], webp:['image/webp'], svg:['image/svg+xml']};

function check(path) {
    if (typeof path!=='string' || path.length>200 || path.includes('..') || !allowed.test(path))
        throw Error('Unexpected static asset path');
    return path;
}
function record(path, bytes) {
    return {path:check(path),size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
function validate(manifest) {
    const files = manifest?.files;
    if (manifest?.version!==1 || !Array.isArray(files) || files.length>limit)
        throw Error('Invalid travel-assets.json');
    let total=0;
    const unique=new Set();
    for (const {path,size,sha256} of files) {
        check(path);
        if (unique.has(path) || !Number.isSafeInteger(size) || size<=0 || size>maxBytes ||
            typeof sha256!=='string' || !/^[0-9a-f]{64}$/.test(sha256)) throw Error('Invalid asset metadata');
        unique.add(path);
        total+=size;
    }
    const paths=[...unique];
    if (total>maxBytes || paths.length<28) throw Error('Incomplete or oversized static asset set');
    for (const prefix of ['chunks/index-','css/index.']) {
        if (paths.filter(p=>p.startsWith(root+prefix)).length!==1) throw Error('Expected one entry: '+prefix);
    }
    for (const prefix of ['chunks/travel-app-','chunks/framework-','chunks/vinext-navigation-',
        'chunks/language-provider-','chunks/map-renderer-','chunks/backup-client-','chunks/settings-',
        'css/travel-app.','media/maplibre-gl-csp-worker.']) {
        if (!paths.some(p=>p.startsWith(root+prefix))) throw Error('Missing static asset: '+prefix);
    }
    return paths;
}

function reader(origin,fetchImpl) {
    if (typeof origin!=='string' ||
        (origin!=='https://travel-memory.uniworld.workers.dev' && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)))
        throw Error('Expected approved asset origin');
    if (new URL(origin).port==='0') throw Error('Invalid local port');
    const deadline=AbortSignal.timeout(120000);
    return async function get(path,type,cap,optional=false) {
        const signal=AbortSignal.any([deadline,AbortSignal.timeout(15000)]);
        // Check decoded bytes, not the compressed Content-Length at the edge.
        const response=await fetchImpl(origin+'/'+path,{
            method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal,
            headers:{'Accept-Encoding':'identity','Cache-Control':'no-cache, no-transform'}
        });
        // Drain the first release's 404 within the same cap to avoid resetting a live connection.
        const missing=optional && response.status===404 && !response.redirected;
        const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (!missing && (response.status!==200 || response.redirected || !response.body || !types[type]?.includes(mime))) {
            await response.body?.cancel();
            throw Error('Invalid asset response for /'+path+' ('+response.status+', '+mime+')');
        }
        const parts=[];
        let size=0;
        for await (const part of response.body ?? []) {
            size+=part.length;
            if (size>cap) throw Error('Oversized response for /'+path);
            if (!missing) parts.push(part);
        }
        if (missing) return null;
        const bytes=Buffer.concat(parts,size);
        if (!size || (['js','css'].includes(type) && /^\s*</.test(bytes.toString('utf8',0,200))))
            throw Error('Missing or invalid bytes for /'+path);
        return bytes;
    };
}

// Read real bootstrap tags, not arbitrary script text or third-party links.
function entryAssets(html,origin) {
    const paths=new Set();
    let boot=false;
    for (const [tag] of html.toString('utf8').matchAll(/<(?:script|link)\b[^>]*>/gi)) {
        const script=/^<script\b/i.test(tag);
        const src=tag.match(script ? /\ssrc\s*=\s*["']([^"']+)["']/i : /\shref\s*=\s*["']([^"']+)["']/i)?.[1];
        if (!src) continue;
        const url=new URL(src,origin);
        if (!url.pathname.startsWith('/'+root)) continue;
        if (url.origin!==new URL(origin).origin) throw Error('Unexpected asset host');
        const path=check(url.pathname.slice(1));
        paths.add(path);
        if (script && path.startsWith(root+'chunks/index-')) boot=true;
    }
    if (!boot || ![...paths].some(p=>p.startsWith(root+'css/index.'))) throw Error('Missing deployed entry or stylesheet');
    return paths;
}

export async function prepareAssets({client,origin,fetchImpl=fetch}) {
    if (!isAbsolute(client)) throw Error('Expected absolute client path');
    const get=reader(origin,fetchImpl);
    const files=[];
    async function scan(dir) {
        for (const entry of await readdir(join(client,dir),{withFileTypes:true})) {
            const path=dir+'/'+entry.name;
            if (entry.isDirectory()) await scan(path);
            else if (entry.isFile()) files.push(record(check(path),await readFile(join(client,path))));
            else throw Error('Unexpected link in client build');
        }
    }
    for (const sub of ['','_next','_next/static']) {
        if (!(await lstat(join(client,sub))).isDirectory()) throw Error('Expected plain build directory');
    }
    await scan('_next/static');
    files.sort((a,b)=>a.path.localeCompare(b.path,'en'));
    const currentManifest={version:1,files};
    const current=validate(currentManifest);
    const existing=new Map(files.map(f=>[f.path,f.sha256]));
    let budget=maxBytes;
    const raw=await get('travel-assets.json','json',128*1024,true);
    const queue=new Set(), expected=new Map(), previousFiles=[], copies=new Map();
    function enqueue(path) {
        queue.add(check(path));
        if (queue.size>limit) throw Error('Too many assets');
    }
    // First release only: follow actual HTML, Vite preload arrays, local static
    // and dynamic imports, plus the separately emitted MapLibre worker URL.
    function discover(bytes,parent) {
        const refs=/["'`]((?:\/?_next\/static\/|\.\.?\/)[\w./-]+\.(?:js|css|woff2|png|webp|svg))["'`]/g;
        for (const [,ref] of bytes.toString('utf8').matchAll(refs)) {
            if (ref.startsWith('.')) {
                enqueue(posix.join(posix.dirname(parent),ref));
            } else enqueue(ref.replace(/^\//,''));
        }
    }
    if (raw) {
        const manifest=JSON.parse(raw.toString('utf8'));
        validate(manifest);
        for (const file of manifest.files) {enqueue(file.path);expected.set(file.path,file);}
    } else {
        for (const path of entryAssets(await get('','html',1024*1024),origin)) enqueue(path);
    }
    for (const path of queue) {
        const type=path.split('.').at(-1);
        const bytes=await get(path,type,Math.min(budget,expected.get(path)?.size ?? maxBytes));
        budget-=bytes.length;
        const file=record(path,bytes);
        const prior=expected.get(path);
        if (prior && (file.size!==prior.size || file.sha256!==prior.sha256)) throw Error('Digest mismatch: '+path);
        if (existing.has(path) && existing.get(path)!==file.sha256) throw Error('Asset collision: '+path);
        previousFiles.push(file);
        if (!existing.has(path)) copies.set(path,bytes);
        if (!raw && (type==='js'||type==='css')) discover(bytes,path);
    }
    const previousManifest={version:1,files:previousFiles};
    const previous=validate(previousManifest);
    // Validate every response before writing. A failed run must not overwrite an existing generation.
    await writeFile(join(client,'travel-assets.json'),JSON.stringify(currentManifest)+'\n',{flag:'wx'});
    for (const [path,bytes] of copies) {
        const target=join(client,path);
        await mkdir(dirname(target),{recursive:true});
        await writeFile(target,bytes,{flag:'wx'});
    }
    return {previous,current,previousManifest,currentManifest};
}

// One probe per phase. Only the caller decides whether to wait for edge propagation.
export async function verifyAssets({origin,fetchImpl=fetch,previousManifest,currentManifest,phase}) {
    if (phase!=='bridge' && phase!=='final') throw Error('Unknown deployment phase');
    const get=reader(origin,fetchImpl);
    const union=new Map();
    for (const manifest of [previousManifest,currentManifest]) {
        validate(manifest);
        for (const file of manifest.files) {
            const prior=union.get(file.path);
            if (prior && (prior.sha256!==file.sha256 || prior.size!==file.size))
                throw Error('Asset collision: '+file.path);
            union.set(file.path,file);
        }
    }
    const active=phase==='bridge' ? previousManifest : currentManifest;
    const expected=new Set(active.files.map(f=>f.path));
    const live=JSON.parse((await get('travel-assets.json','json',128*1024)).toString('utf8'));
    validate(live);
    if (live.files.length!==expected.size || live.files.some(({path,size,sha256})=>
        !expected.has(path) || union.get(path).size!==size || union.get(path).sha256!==sha256))
        throw Error('Unexpected manifest in '+phase);
    for (const path of entryAssets(await get('','html',1024*1024),origin)) {
        if (!expected.has(path)) throw Error('Mixed HTML in '+phase+': '+path);
    }
    const files=[...union.values()];
    for (let i=0;i<files.length;i+=5) {
        await Promise.all(files.slice(i,i+5).map(async ({path,size,sha256})=>{
            const bytes=await get(path,path.split('.').at(-1),size);
            if (bytes.length!==size || record(path,bytes).sha256!==sha256) throw Error('Digest mismatch: '+path);
        }));
    }
}

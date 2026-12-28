// Keep the production Worker and its exact, already-built client files together.
// No rebuilding an old commit: generated chunk names can change between builds.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { prepareAssets, verifyAssets } from './release-assets.mjs';

const site = 'https://travel-memory.uniworld.workers.dev';
const worker = 'travel-memory';
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const readJSON = async path => JSON.parse(await readFile(path, 'utf8'));
const saveJSON = (path, value) => writeFile(path, JSON.stringify(value)+'\n');

// Keep authenticated requests separate from public asset reads. Never serialize
// the API envelope (which can include bindings) or log the response body.
export function versionReader({account,token,fetchImpl=fetch}) {
    if (!/^[a-f\d]{32}$/i.test(account) || !token) throw Error('Missing deployment credentials');
    async function get(path) {
        const res = await fetchImpl('https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/'+path,{
            headers:{Authorization:'Bearer '+token}, redirect:'error', signal:AbortSignal.timeout(30000)
        });
        if (!res.ok) throw Error('Worker version lookup failed: HTTP '+res.status);
        const data = await res.json();
        if (!data.success || !data.result) throw Error('Worker version lookup failed');
        return data.result;
    }
    return {
        async active() {
            const {deployments} = await get('scripts/'+worker+'/deployments');
            const versions = deployments?.[0]?.versions;
            if (versions?.length!==1 || versions[0].percentage!==100 || !uuid.test(versions[0].version_id))
                throw Error('Expected one active production version at 100%');
            return versions[0].version_id;
        },
        async read(id) {
            if (!uuid.test(id)) throw Error('Invalid Worker version');
            const version = await get('workers/'+worker+'/versions/'+id+'?include=modules');
            if (version.id!==id) throw Error('Unexpected Worker version');
            return version;
        },
    };
}

export function serverModules(version,previous) {
    const modules = new Map();
    let total = 0;
    if (version.main_module?.replace(/^\.\//,'')!=='index.js' || !Array.isArray(version.modules))
        throw Error('Expected a modular Worker');
    for (const item of version.modules) {
        const name = item.name.replace(/^\.\//,'');
        if (name==='_headers' && item.content_type==='text/plain') continue; // generated in client
        if (!/^(?:[\w~-]+\/)*[\w~.-]+\.m?js$/.test(name) || name.includes('..') || name.startsWith('.') ||
            item.content_type!=='application/javascript+module' || modules.has(name))
            throw Error('Unexpected Worker module');
        const content = Buffer.from(item.content_base64,'base64');
        total += content.length;
        if (!content.length || total>32*1024*1024 || content.toString('base64')!==item.content_base64)
            throw Error('Invalid Worker module contents');
        modules.set(name,content);
    }
    const assets = modules.get('vinext-client-assets.js')?.toString('utf8') || '';
    const refs = new Set(assets.match(/_next\/static\/[\w./-]+\.(?:js|css)/g));
    if (!modules.has('index.js') || !modules.has('ssr/index.js') ||
        ![...refs].some(path=>path.startsWith('_next/static/chunks/index-')) ||
        ![...refs].every(path=>previous.includes(path)))
        throw Error('The deployed Worker and previous static assets do not match');
    return modules;
}

export async function prepareRelease({dist,origin,reader,fetchImpl=fetch}) {
    const config = await readJSON(join(dist,'server/wrangler.json'));
    if (config.name!==worker || !config.no_bundle || config.main!=='index.js' ||
        config.assets?.directory!=='../client' || !config.keep_vars)
        throw Error('Unexpected Worker build configuration');
    const id = await reader.active();
    const version = await reader.read(id);
    if (version.compatibility_date!==config.compatibility_date ||
        JSON.stringify(version.compatibility_flags)!==JSON.stringify(config.compatibility_flags))
        throw Error('Review Worker compatibility settings before switching');
    const client = join(dist,'client');
    const generations = await prepareAssets({client,origin,fetchImpl});
    const modules = serverModules(version,generations.previous);
    const bridge = join(dist,'bridge');
    const server = join(bridge,'server');
    // A separate sibling directory prevents Wrangler from picking up the new
    // server modules, local .dev.vars, or private files as public assets.
    await mkdir(bridge);
    await mkdir(server);
    for (const [name,bytes] of modules) {
        const file = join(server,name);
        await mkdir(dirname(file),{recursive:true});
        await writeFile(file,bytes,{flag:'wx'});
    }
    const {name,main,no_bundle,rules,compatibility_date,compatibility_flags,keep_vars,workers_dev,
        preview_urls,d1_databases,r2_buckets,assets} = config;
    await saveJSON(join(server,'wrangler.json'),{name,main,no_bundle,rules,compatibility_date,
        compatibility_flags,keep_vars,workers_dev,preview_urls,r2_buckets,assets,
        d1_databases:d1_databases.map(db=>({...db,migrations_dir:'../../../drizzle'}))});
    const staged = join(bridge,'client');
    const headers = await readFile(join(client,'_headers'),'utf8');
    await writeFile(join(client,'_headers'),headers+'\n/travel-assets.json\n  Cache-Control: no-store\n');
    await cp(client,staged,{recursive:true});
    await saveJSON(join(staged,'travel-assets.json'),generations.previousManifest);
    const entry = generations.previous.find(path=>path.startsWith('_next/static/chunks/index-'));
    await saveJSON(join(staged,'vinext-client-entry-manifest.json'),{appBrowserEntry:entry});
    if (await reader.active()!==id) throw Error('Deployment changed during preparation');
    return generations;
}

// A local sample cannot prove global propagation. Require multiple complete
// successes spread over time before promoting, and stop on sustained failures.
export async function waitForRelease(check,{samples=3,attempts=7,delay=30000}={}) {
    let consecutive=0;
    for (let attempt=1;attempt<=attempts;attempt++) {
        try {
            await check();
            if (++consecutive>=samples) return;
        } catch (error) {
            consecutive=0;
            if (attempt+samples>attempts) throw error;
            console.warn('Release not yet consistent, repeating verification');
        }
        await sleep(delay);
    }
    throw Error('Release did not stabilize');
}

// Bind the same D1/R2 resources for both stages. Local tests use Miniflare
// bindings and never invoke this production-only setup.
export function bindProduction(config,env) {
    const db = config.d1_databases?.find(item=>item.binding==='DB');
    const bucket = config.r2_buckets?.find(item=>item.binding==='BUCKET');
    if (!db || !bucket || !uuid.test(env.D1_DATABASE_ID) ||
        env.D1_DATABASE_NAME!=='travel-memory-db' || env.R2_BUCKET_NAME!=='travel-memory-photos')
        throw Error('Missing or unexpected production resource bindings');
    Object.assign(db,{database_name:env.D1_DATABASE_NAME,database_id:env.D1_DATABASE_ID,migrations_dir:'../../drizzle'});
    bucket.bucket_name = env.R2_BUCKET_NAME;
    return config;
}

async function main(action) {
    const dist = resolve('dist');
    if (action==='prepare') {
        const reader = versionReader({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN});
        const path = join(dist,'server/wrangler.json');
        await saveJSON(path,bindProduction(await readJSON(path),process.env));
        const result = await prepareRelease({dist,origin:site,reader});
        console.log('Prepared overlap:',result.previous.length,'previous,',result.current.length,'current assets');
        return;
    }
    if (!['bridge','final'].includes(action)) throw Error('Expected prepare, bridge or final');
    const previousManifest = await readJSON(join(dist,'bridge/client/travel-assets.json'));
    const currentManifest = await readJSON(join(dist,'client/travel-assets.json'));
    await waitForRelease(()=>verifyAssets({origin:site,previousManifest,currentManifest,phase:action}),
        action==='bridge' ? {} : {samples:2,delay:10000});
    console.log('Verified both asset generations:',action);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main(process.argv[2]);

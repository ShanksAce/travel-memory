// npm run test:switch -- <previous dist>. Both inputs are read only.
// Miniflare serves A, B, A+both asset sets, and B+both asset sets.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { prepareRelease, versionReader } from './release.mjs';
import { prepareAssets, verifyAssets } from './release-assets.mjs';
import { checkSwitch } from '../tests/release-switch.mjs';

if (!process.argv[2]) throw Error('Supply the previous built dist folder (see docs/DEPLOYMENT.md)');
const old = resolve(process.argv[2]);
const current = resolve('dist');
assert.notEqual(old,current);
await mkdir('work',{recursive:true});
const temp = await mkdtemp(resolve('work/verification-switch-'));
const {Miniflare} = createRequire(import.meta.resolve('wrangler'))('miniflare');
const workers=[];
const config = async root => JSON.parse(await readFile(join(root,'server/wrangler.json'),'utf8'));
const scripts = async root => (await readdir(join(root,'server'),{recursive:true})).filter(path=>/\.m?js$/.test(path));

async function serve(root,client=join(root,'client')) {
    const cfg = await config(root);
    assert.equal(cfg.main,'index.js');
    assert.equal(cfg.assets.directory,'../client');
    const modulesRoot = join(root,'server');
    const names = [cfg.main,...(await scripts(root)).filter(p=>p!==cfg.main)];
    const server = new Miniflare({
        host:'127.0.0.1',port:0,name:cfg.name,
        compatibilityDate:cfg.compatibility_date,compatibilityFlags:cfg.compatibility_flags,
        assets:{directory:client, workerName:cfg.name,routerConfig:{has_user_worker:true}},
        modulesRoot,modules:names.map(file=>({type:'ESModule',path:join(modulesRoot,file)})),
        d1Databases:['DB'],r2Buckets:['BUCKET'],
        outboundService:()=>new Response('External requests disabled',{status:403})
    });
    workers.push(server);
    return (await server.ready).origin;
}

// Stand in for Cloudflare's authenticated responses with the exact previous
// modules, not a recompiled approximation or a copy of any server environment.
async function fixtureReader(root) {
    const {main,compatibility_date,compatibility_flags} = await config(root);
    const id = '12345678-1234-1234-1234-123456789abc';
    const modules = await Promise.all((await scripts(root)).map(async file=>({
        name:file.split(sep).join('/'),content_type:'application/javascript+module',
        content_base64:(await readFile(join(root,'server',file))).toString('base64')
    })));
    const prefix = 'https://api.cloudflare.com/client/v4/accounts/'+'a'.repeat(32)+'/workers/';
    return versionReader({account:'a'.repeat(32),token:'fixture',fetchImpl:async(url,options)=>{
        assert.equal(options.redirect,'error');
        assert.equal(options.headers.Authorization,'Bearer fixture');
        if (url===prefix+'scripts/travel-memory/deployments')
            return Response.json({success:true,result:{deployments:[{versions:[{version_id:id,percentage:100}]}]}});
        assert.equal(url,prefix+'workers/travel-memory/versions/'+id+'?include=modules');
        return Response.json({success:true,result:{id,main_module:main,compatibility_date,compatibility_flags,
            modules,bindings:[{type:'secret_text',name:'TEST',text:'never-copy-server-bindings'}]}});
    }});
}

try {
    const oldURL = await serve(old);
    const newURL = await serve(current);
    await mkdir(join(temp,'server'));
    await writeFile(join(temp,'server/wrangler.json'),JSON.stringify(await config(current)));
    const client=join(temp,'client');
    await cp(join(current,'client'),client,{recursive:true});
    const generations=await prepareRelease({dist:temp,origin:oldURL,reader:await fixtureReader(old)});
    const bridge=join(temp,'bridge');
    assert.deepEqual((await scripts(bridge)).sort(),(await scripts(old)).sort());
    assert.ok(!JSON.stringify(await config(bridge)).includes('never-copy-server-bindings'));
    assert.ok(!generations.previous.every(p=>generations.current.includes(p)),'Builds must have distinct hashes');
    for (const path of await readdir(join(old,'client/_next/static'),{recursive:true})) {
        if (!/\.(?:js|css)$/.test(path) || /_(?:build|ssg)Manifest\.js$/.test(path)) continue;
        const asset='_next/static/'+path.split(sep).join('/');
        assert.ok(generations.previous.includes(asset),'Missing previous asset '+asset);
    }
    const bridgeURL=await serve(bridge);
    const finalURL=await serve(current,client);
    await verifyAssets({...generations,origin:bridgeURL,phase:'bridge'});
    await verifyAssets({...generations,origin:finalURL,phase:'final'});
    await assert.rejects(verifyAssets({...generations,origin:bridgeURL,phase:'final'}),/Unexpected manifest/);
    for (const url of [bridgeURL,finalURL]) {
        for (const [path,status] of [['/_next/static/chunks/nonexistent-aaaaaaaa.js',404],['/api/data',401]]) {
            const response = await fetch(url+path);
            await response.arrayBuffer();
            assert.equal(response.status,status,path);
        }
    }
    const next=join(temp,'next');
    await cp(join(old,'client'),next,{recursive:true});
    const rotated=await prepareAssets({client:next,origin:finalURL});
    assert.deepEqual(rotated.previousManifest,generations.currentManifest);
    console.log('PASS overlap, wrong phase rejection, genuine 404, anonymous 401, manifest rotation.',
        generations.previous.length,'old,',generations.current.length,'new,',
        new Set([...generations.previous,...generations.current]).size,'unique assets');
    await checkSwitch({oldURL,newURL,bridgeURL,finalURL,...generations});
} finally {
    await Promise.all(workers.map(w=>w.dispose()));
}

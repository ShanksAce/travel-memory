import assert from 'node:assert/strict';
import test from 'node:test';
import { bindProduction, serverModules, versionReader, waitForRelease } from '../scripts/release.mjs';

const account='1'.repeat(32);
const id='12345678-1234-1234-1234-123456789abc';
const source='_next/static/chunks/index-ABC12345.js';
const moduleFile=(name,content='export default {}')=>({name,content_type:'application/javascript+module',
    content_base64:Buffer.from(content).toString('base64')});
const files=[moduleFile('index.js'),moduleFile('ssr/index.js'),moduleFile('vinext-client-assets.js',JSON.stringify([source]))];

test('Only a single, identified production Worker can supply the bridge',async()=>{
    const current={version_id:id,percentage:100};
    for(const versions of [[],[current,current],[{...current,percentage:50}],[{...current,version_id:'../index'}]]) {
        const reader=versionReader({account,token:'fixture',fetchImpl:async()=>Response.json({
            success:true,result:{deployments:[{versions}]}
        })});
        await assert.rejects(reader.active(),/one active/);
    }
    const denied=versionReader({account,token:'fixture',fetchImpl:async()=>new Response('private',{status:403})});
    await assert.rejects(denied.active(),{message:'Worker version lookup failed: HTTP 403'});
    await assert.rejects(denied.read('../'),/Invalid Worker version/);
    assert.throws(()=>versionReader({account:'bad',token:'fixture'}),/credentials/);
});

test('Bridge only accepts matching Worker modules and never writes untrusted paths or bindings',()=>{
    const version={main_module:'index.js',modules:files,bindings:[{type:'secret_text'}]};
    assert.deepEqual([...serverModules(version,[source]).keys()],files.map(f=>f.name));
    assert.throws(()=>serverModules(version,[]),/do not match/);
    for (const name of ['../escape.js','/absolute.js','C:\\escape.js','foo/../escape.js','.dev.vars','index.js']) {
        assert.throws(()=>serverModules({...version,modules:[...files,moduleFile(name)]},[source]),/Unexpected Worker/);
    }
    assert.throws(()=>serverModules({...version,modules:[...files,{...files[0],name:'data.js',content_type:'text/plain'}]},[source]),/Unexpected Worker/);
});

test('Both deployments use the existing production resources',()=>{
    const base={d1_databases:[{binding:'DB'}],r2_buckets:[{binding:'BUCKET'}],keep_vars:true};
    const env={D1_DATABASE_ID:id,D1_DATABASE_NAME:'travel-memory-db',R2_BUCKET_NAME:'travel-memory-photos'};
    assert.throws(()=>bindProduction(base,{...env,D1_DATABASE_ID:''}),/bindings/);
    assert.throws(()=>bindProduction(base,{...env,R2_BUCKET_NAME:'test'}),/bindings/);
    const config=bindProduction(base,env);
    assert.equal(config.d1_databases[0].database_id,id);
    assert.equal(config.r2_buckets[0].bucket_name,env.R2_BUCKET_NAME);
    assert.equal(config.keep_vars,true);
});

test('An intermittent miss resets the overlap window, persistent misses stop promotion',async()=>{
    let count=0;
    await waitForRelease(async()=>{if (++count===2) throw Error('simulated stale edge');},{delay:0,samples:3,attempts:5});
    assert.equal(count,5);
    count=0;
    await assert.rejects(waitForRelease(async()=>{count++;throw Error('missing asset');},
        {delay:0,samples:2,attempts:3}),/missing asset/);
    assert.equal(count,2);
});

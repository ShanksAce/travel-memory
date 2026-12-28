import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const test = process.argv.includes('--test-local');
const cities = process.argv.includes('--cities');
if (cities && !test) throw Error('Use --cities with test:local or test:built');
const port = test ? 8791 : 5181;
const base = 'http://127.0.0.1:' + port;
const temp = resolve('work', test ? 'verification-' + Date.now() : 'preview');
const state = test ? resolve(temp, 'state') : resolve('.wrangler/state');
mkdirSync(temp, {recursive:true});
const env = {...process.env, CI:'true', WRANGLER_WRITE_LOGS:'false', WRANGLER_SEND_METRICS:'false',
    WRANGLER_REGISTRY_PATH:resolve(temp,'registry'), XDG_CONFIG_HOME:resolve(temp,'config'),
    WRANGLER_LOG_PATH:resolve(temp,'wrangler.log'), TEST_BASE_URL:base};
const wrangler = resolve('node_modules/wrangler/wrangler-dist/cli.js');
async function run(args, cwd=process.cwd()) {
    const child = spawn(process.execPath,args,{cwd,env,stdio:'inherit'});
    const [code] = await once(child,'exit');
    if (code !== 0) throw Error('Command failed: ' + args[0]);
}
await run([wrangler,'d1','migrations','apply','DB','--local','--config','wrangler.jsonc','--persist-to',state]);
const built = test && process.argv.includes('--built');
env.TRAVEL_TEST_STATE = state;
env.NO_COLOR = '1';
const server = spawn(process.execPath, built ? ['scripts/test-built.mjs'] : [
    'node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'
], {env,stdio:['ignore','pipe', test ? 'pipe' : 'inherit']});
// Keep Worker diagnostics visible and catch exifr falling back to Node-only readers.
let exifLoadFailed = false;
let disconnected = false;
if (test) {
    for (const stream of [server.stdout, server.stderr]) {
        let tail = '';
        stream.on('data', chunk => {
            const text = tail + chunk;
            if (/Couldn't load (?:fs|zlib)\b/.test(text)) exifLoadFailed = true;
            if (cities && /WSASend\(\):\s*#10053\b/.test(text)) disconnected = true;
            tail = text.slice(-64);
        });
    }
    server.stderr.pipe(process.stderr, {end:false});
}
let ready = false;
server.stdout.on('data',chunk=>{
    const line = String(chunk);
    if (line.includes(base+'/')) ready=true;
    if (test || /ERROR|Starting local server/.test(line)) console.log(line);
});
const closed = once(server,'close');
try {
    const deadline = Date.now()+45000;
    let healthy=false;
    while(Date.now()<deadline && server.exitCode===null) {
        await wait(350);
        if (!ready) continue;
        try {
            const get = path=>fetch(base+path,{signal:AbortSignal.timeout(4000),redirect:'manual'});
            const page = await get('/demo/tokyo');
            const api = await get('/api/data');
            if(page.status===200 && (await page.text()).includes('行旅錄') && api.status===401) {
                healthy=true;
                break;
            }
        } catch { /* Retry only read-only checks during startup. */ }
    }
    if(!healthy) throw Error('Local preview failed. Check port ' + port + ' and ' + temp);
    console.log('Local preview OK (Tokyo 200, anonymous API 401): ' + base);
    if (!test && process.argv.includes('--check-oauth')) {
        const res = await fetch(base+'/api/auth/google',{redirect:'manual', signal:AbortSignal.timeout(5000)});
        const dest = new URL(res.headers.get('location') || base);
        if (res.status !== 302 || dest.origin !== 'https://accounts.google.com' ||
            dest.searchParams.get('redirect_uri') !== base+'/api/auth/google/callback') {
            throw Error('OAuth redirect check failed');
        }
        console.log('Google callback URL verified locally. No external sign-in performed.');
    } else if(test) {
        const failed = [];
        for(const name of ['integration','exif-integration','account-integration'])
            await run([resolve('tests',name+'.mjs')],temp).catch(e=>{console.error(e.message);failed.push(name)});
        if (!failed.length) {
            // Only the disposable D1 instance receives a second fixture. No test HTTP endpoint.
            const sql = "INSERT INTO users(id,email,display_name,password_hash,password_salt,password_iterations,created_at) SELECT 'fixture-b','b@travel-memory.test','B',password_hash,password_salt,password_iterations,created_at FROM users WHERE email='integration@travel-memory.test'";
            await run([wrangler,'d1','execute','DB','--local','--config','wrangler.jsonc','--persist-to',state,'--command',sql]);
            await run([resolve('tests','isolation.mjs')],temp);
        }
        if (cities) await run([resolve('tests','city-stress.mjs')],temp);
        if (exifLoadFailed) failed.push('EXIF Worker module loading');
        else console.log('PASS Worker started and handled uploads without exifr fs/zlib warnings');
        if(failed.length) throw Error('Failed suites: '+failed.join(', '));
    } else {
        console.log('Keep this window open. Press Ctrl+C to stop.');
        if (process.platform === 'win32' && process.argv.includes('--open-browser') && !process.env.CI) {
            const path = process.argv.includes('--google-register') ? '/api/auth/google?mode=register' : '/demo/tokyo';
            const browser = spawn('cmd.exe', ['/d','/c','start',base+path], {windowsHide:true,stdio:'ignore'});
            browser.on('error',()=>console.warn('Open the local URL manually.'));
        }
        const [code] = await closed;
        process.exitCode=code??1;
    }
} finally {
    if(server.exitCode===null) server.kill();
    if (cities) {
        // The Worker can report a socket error after Chrome has already exited.
        await closed;
        if (disconnected) {
            console.error('FAIL city stress: Worker connection aborted (#10053)');
            process.exitCode = 1;
        }
    }
}

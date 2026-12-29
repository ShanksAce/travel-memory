// A fresh, disposable browser profile. No production origin or real visitor journal.
import assert from 'node:assert/strict';

const deferred = /\/(?:backup-client|backup-archive|exifr|full\.esm|stop-search|tokyo-preview|trip-samples|world-routes|sample-images)(?:-[\w-]+)?\.(?:m?js|tsx?)$|\/trip-samples\//;
const trip = {id:'startup-trip',title:'東京測試',country:'日本',city:'東京',
    start_date:'2020-02-01',end_date:'2020-02-03',created_at:'2020-01-01T00:00:00Z',description:''};
const journal = {data:{trips:[trip],places:[],photos:[],diaries:[],itinerary:[],tasks:[]},
    files:{},revision:'startup-fixture'};

// Use add, never put, so a pre-existing journal cannot be replaced.
async function fixture(value) {
    const db=await new Promise((resolve,reject)=>{
        const request=indexedDB.open('travel-memory-guest',1);
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
    });
    try {
        const tx=db.transaction('state',value?'readwrite':'readonly');
        const store=tx.objectStore('state');
        const request=value?store.add(value,'journal'):store.get('journal');
        await new Promise((resolve,reject)=>{
            tx.oncomplete=resolve;
            tx.onabort=()=>reject(tx.error);
        });
        return request.result;
    } finally { db.close(); }
}

// Preserve real IDB requests and transactions. Delay only delivery of one success.
// The original result must be closed without starting a stale read.
function simulate(base) {
    if (location.origin!==base || self!==top) return;
    const state=window.startupProbe={opens:[],blocked:0,lateClosed:false,lateReads:0,empty:false};
    const open=IDBFactory.prototype.open;
    IDBFactory.prototype.open=function(name,...args) {
        const request=open.call(this,name,...args);
        if(name!=='travel-memory-guest') return request;
        const mode=sessionStorage.getItem('startup-mode');
        state.opens.push(performance.now());
        if(mode==='blocked' || mode==='stalled' || mode==='steady' || (mode==='slow' && state.opens.length===1)) {
            request.addEventListener('success',event=>{
                event.stopImmediatePropagation();
                const db=request.result;
                if(mode==='stalled') { db.close(); return; }
                if(mode==='blocked') {
                    db.close();
                    state.blocked++;
                    request.dispatchEvent(new Event('blocked'));
                    return;
                }
                const close=db.close.bind(db), transaction=db.transaction.bind(db);
                db.close=()=>{state.lateClosed=true;close();};
                if(state.opens.length===1) db.transaction=(...input)=>{state.lateReads++;return transaction(...input);};
                setTimeout(()=>request.dispatchEvent(new Event('success')),mode==='steady'?7000:10000);
            },{once:true});
        }
        return request;
    };
    new MutationObserver(()=>{
        const cities=document.querySelectorAll('.world-stats dd')[1];
        if(cities?.textContent==='0') state.empty=true;
    }).observe(document,{subtree:true,childList:true,characterData:true});
}

async function settled(page) {
    await page.waitForLoadState('networkidle');
    await page.evaluate(async()=>{
        await document.fonts.ready;
        await Promise.allSettled(document.getAnimations().filter(a=>
            Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished));
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    });
}

export async function checkStartup(browser,base) {
    assert.equal(base,'http://127.0.0.1:8791');
    assert.equal(process.env.TEST_BASE_URL,base);
    assert.ok(process.env.TRAVEL_TEST_STATE,'Use the isolated local test runner');
    const context=await browser.newContext({serviceWorkers:'block',locale:'zh-TW',timezoneId:'Asia/Taipei'});
    const page=await context.newPage();
    page.setDefaultTimeout(17000);
    const stats=page.locator('.world-stats dd');
    const alert=page.locator('.error-banner[role="alert"]');
    const errors=[],optional=[],pending=new Set(),failed=[];
    const observe=request=>{
        const url=new URL(request.url());
        if(url.origin===base && deferred.test(url.pathname)) optional.push(url.pathname);
    };
    const ready=async values=>{
        try {
            await stats.first().waitFor({state:'visible',timeout:17000});
        } catch (error) {
            // Capture only local resource paths and readiness signals, never the journal or headers.
            const details=await page.evaluate(()=>({
                ready:document.readyState, opens:window.startupProbe?.opens,
                loading:!!document.querySelector('.loading'),
                alert:!!document.querySelector('.error-banner')
            }));
            console.error('Startup diagnostic',details,{pending:[...pending].map(r=>new URL(r.url()).pathname),failed,errors});
            throw error;
        }
        assert.deepEqual(await stats.allTextContents(),values);
        assert.equal(await alert.count(),0);
    };
    const expected=['1','1','1','3','0'];
    try {
        page.on('pageerror',error=>errors.push(error.message));
        page.on('request',r=>{if(r.url().startsWith(base+'/')) pending.add(r);});
        page.on('requestfinished',r=>pending.delete(r));
        page.on('requestfailed',r=>{if(pending.delete(r)) failed.push(new URL(r.url()).pathname);});
        // Only the decorative remote cover is stubbed. Observe the actual local module graph.
        await page.route('https://upload.wikimedia.org/**',route=>route.fulfill({status:204}));
        page.on('request',observe);
        const started=Date.now();
        await page.goto(base+'/',{waitUntil:'domcontentloaded'});
        await ready(['0','0','0','0','0']);
        const elapsed=Date.now()-started;
        assert.ok(elapsed<17000,'Home took '+elapsed+' ms from navigation to visible stats');
        await settled(page);
        page.off('request',observe);
        assert.deepEqual(optional,[],'Home must not request the backup, EXIF or sample bundles');
        console.log('PASS fresh home in',elapsed,'ms without backup, EXIF, stop search or trip sample requests');

        // A slow optional dialog must be dismissible before the chunk resolves.
        let release;
        const held=new Promise(resolve=>{release=resolve;});
        const preview=url=>/\/tokyo-preview(?:-[\w-]+)?\.(?:js|tsx)$/.test(url.pathname);
        await page.route(preview,async route=>{await held; await route.continue();});
        try {
            await page.locator('.site-links button').nth(1).click();
            await page.locator('.demo-button').click();
            const pendingDialog=page.locator('dialog[open][aria-label="探索旅行範本"]');
            await pendingDialog.getByRole('status').waitFor();
            await pendingDialog.getByRole('button',{name:'關閉'}).click();
            await pendingDialog.waitFor({state:'hidden'});
        } finally { release(); }
        await settled(page);
        await page.unroute(preview);
        assert.equal(await page.locator('dialog[open]').count(),0);
        await page.locator('.demo-button').click();
        await page.locator('dialog[open] #tokyo-title').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('dialog[open]').waitFor({state:'hidden'});
        await settled(page);
        console.log('PASS slow template can be dismissed, does not reopen by itself, and opens on demand');

        await page.evaluate(fixture,journal);
        await page.addInitScript(simulate,base);
        await page.evaluate(()=>sessionStorage.setItem('startup-mode','slow'));
        await page.reload({waitUntil:'domcontentloaded'});
        await ready(expected);
        const early=await page.evaluate(()=>window.startupProbe);
        assert.equal(early.opens.length,2);
        const retryMs=early.opens[1]-early.opens[0];
        assert.ok(retryMs>=5500 && retryMs<10000,'Expected one retry around 6s, got '+retryMs+'ms');
        assert.equal(early.lateClosed,false,'The retry should finish before the first open returns');
        await page.waitForFunction(()=>window.startupProbe.lateClosed);
        await settled(page);
        const slow=await page.evaluate(()=>window.startupProbe);
        assert.equal(slow.lateReads,0);
        assert.equal(slow.empty,false);
        await ready(expected);
        console.log('PASS delayed 10s guest open, retry at',Math.round(retryMs),'ms, late connection closed without reading');

        await page.evaluate(()=>sessionStorage.setItem('startup-mode','steady'));
        await page.reload({waitUntil:'domcontentloaded'});
        await ready(expected);
        const steady=await page.evaluate(()=>window.startupProbe);
        assert.equal(steady.opens.length,2);
        assert.equal(steady.lateReads,0);
        assert.equal(steady.empty,false);
        console.log('PASS consistently slow reads (7s each) can finish on the second attempt');

        await page.evaluate(()=>sessionStorage.setItem('startup-mode','stalled'));
        await page.reload({waitUntil:'domcontentloaded'});
        await alert.waitFor();
        const stalled=await page.evaluate(()=>window.startupProbe);
        assert.equal(stalled.opens.length,2);
        assert.equal(stalled.empty,false);
        assert.equal(await stats.count(),0);
        assert.equal(await page.locator('.loading').count(),0);
        assert.equal(await alert.locator('a').getAttribute('href'),'/');
        assert.ok(await page.locator('.site-actions button.primary').isDisabled());
        console.log('PASS stalled reads stop after one retry, no spinner or false zeros');

        await page.evaluate(()=>sessionStorage.setItem('startup-mode','blocked'));
        await page.reload({waitUntil:'domcontentloaded'});
        await alert.waitFor();
        const blocked=await page.evaluate(()=>window.startupProbe);
        assert.ok(blocked.blocked>0);
        assert.equal(blocked.empty,false);
        assert.equal(await stats.count(),0);
        await page.evaluate(()=>sessionStorage.removeItem('startup-mode'));
        await alert.getByRole('link',{name:'重新載入'}).click();
        await ready(expected);
        await settled(page);
        assert.equal(await page.evaluate(()=>window.startupProbe.empty),false);
        assert.deepEqual(await page.evaluate(fixture),journal);
        assert.deepEqual(errors,[]);
        console.log('PASS blocked guest storage shows retry instead of empty stats and reload preserves the journal');
    } finally {
        await context.close();
    }

    // This link has to be usable even when no client code has run.
    const unhydrated=await browser.newPage({javaScriptEnabled:false,locale:'zh-TW',viewport:{width:320,height:650}});
    try {
        await unhydrated.goto(base+'/demo/tokyo?presentation=seoul',{waitUntil:'domcontentloaded'});
        const link=unhydrated.locator('.loading a');
        await link.waitFor({state:'visible',timeout:12000});
        assert.equal(await link.getAttribute('href'),'/demo/tokyo?presentation=seoul');
        await unhydrated.waitForLoadState('networkidle');
        console.log('PASS server-rendered reload link preserves Seoul presentation without client JavaScript');
    } finally {
        await unhydrated.context().close();
    }
}

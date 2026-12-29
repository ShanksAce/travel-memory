// Exercise two releases through one browser origin. Only the test Workers receive requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const limit=17_000;
const style={version:8,sources:{},layers:[{id:'ground',type:'background',paint:{'background-color':'#93bfea'}}]};
const staticPath='/_next/static/';

export async function checkSwitch({oldURL,newURL,bridgeURL,finalURL,previous,current}) {
    for (const url of [oldURL,newURL,bridgeURL,finalURL]) {
        assert.equal(typeof url,'string');
        assert.match(url,/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/);
        assert.equal(new URL(url).hostname,'127.0.0.1');
    }
    const {chromium}=createRequire(import.meta.url)('playwright-core');
    const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
    const origin=new URL(oldURL).origin;

    async function scenario(label,html,initial,after,mobile=false,negative=false) {
        const context=await browser.newContext({locale:'zh-TW',serviceWorkers:'block',hasTouch:mobile,isMobile:mobile,
            viewport:mobile?{width:390,height:844}:{width:1366,height:900}});
        const errors=[], files=[];
        let assets=initial;
        try {
            await context.route('**/*',async route=>{
                const request=route.request(), url=new URL(request.url()), path=url.pathname;
                if(request.method()!=='GET') {
                    errors.push(request.method()+' '+path);
                    return route.abort();
                }
                if(url.origin!==origin) return route.fulfill(url.href==='https://tiles.openfreemap.org/styles/liberty'
                    ? {json:style,headers:{'access-control-allow-origin':'*'}} : {status:204});
                const source=path.startsWith(staticPath)?assets:html;
                try {
                    const response=await route.fetch({url:source+path+url.search,maxRedirects:0,timeout:limit});
                    const type=response.headers()['content-type']||'';
                    const expected=path.endsWith('.js')?/^(application|text)\/(java|ecma)script\b/i:
                        path.endsWith('.css')?/^text\/css\b/i:request.isNavigationRequest()?/^text\/html\b/i:null;
                    if(!response.ok() || (expected && !expected.test(type))) errors.push([path,response.status(),type]);
                    if(path.startsWith(staticPath)) files.push({path,source});
                    await route.fulfill({response});
                } catch(error) {
                    errors.push(path+' '+error.message);
                    await route.abort().catch(()=>{});
                }
            });
            const page=await context.newPage();
            page.setDefaultTimeout(limit);
            page.on('pageerror',e=>errors.push(e.message));
            page.on('console',m=>{if(/Hydration failed|inconsistently optimized/.test(m.text())) errors.push(m.text());});
            let documents=0;
            // A pushState changes the URL without loading a new document.
            page.on('request',req=>{if(req.isNavigationRequest() && req.frame()===page.mainFrame()) documents++;});
            const button=name=>page.getByRole('button',{name,exact:true}).first();
            const start=Date.now();
            if(negative) {
                const [missing]=await Promise.all([
                    page.waitForResponse(r=>r.status()===404 && new URL(r.url()).pathname.startsWith(staticPath)
                        && /\.(js|css)$/.test(new URL(r.url()).pathname)),
                    page.goto(origin+'/',{waitUntil:'commit'})
                ]);
                await page.waitForLoadState('networkidle');
                const missingAssets=errors.filter(row=>Array.isArray(row) && row[1]===404 && row[0].startsWith(staticPath));
                // Two builds of the same release often share all CSS but have different scripts.
                const [from,to]=html===oldURL?[previous,current]:[current,previous];
                const missingPaths=new Set(missingAssets.map(([path])=>path.slice(1)));
                for(const prefix of ['_next/static/chunks/index-','_next/static/css/index.']) {
                    const entry=from.find(path=>path.startsWith(prefix));
                    assert.ok(entry,label+' missing control entry');
                    assert.equal(missingPaths.has(entry),!to.includes(entry),label+' '+entry);
                }
                for(const path of missingPaths) assert.ok(from.includes(path) && !to.includes(path),label+' unexpected 404 '+path);
                console.log(label,missingAssets.length,'expected 404s including',new URL(missing.url()).pathname);
                return;
            }
            await page.goto(origin+'/',{waitUntil:'commit'});
            const stats=page.locator('.world-stats dd');
            // Older pages from before the trip counter still have four statistics.
            const emptyStats = async () => {
                const values=await stats.allTextContents();
                const legacy=(html===oldURL || html===bridgeURL) && values.length===4;
                assert.deepEqual(values,Array(legacy?4:5).fill('0'));
            };
            await stats.first().waitFor({timeout:Math.max(1,limit-(Date.now()-start))});
            const elapsed=Date.now()-start;
            assert.ok(elapsed<=limit,label+' exceeded 17s');
            await emptyStats();
            await page.locator('.world-visual-3d canvas').waitFor();
            await page.waitForLoadState('networkidle');
            for(const ext of ['.js','.css']) assert.ok(files.some(f=>f.source===initial && f.path.endsWith(ext)),label+' cold '+ext);
            assert.deepEqual(errors,[],label);

            // Keep the document alive across the switch. The first map import must use the other release.
            const cold=files.length;
            assets=after;
            await button('探索旅行範本').click();
            const dialog=page.locator('dialog[open][aria-labelledby="tokyo-title"]');
            await dialog.locator('h2').filter({hasText:'東京'}).waitFor();
            await dialog.locator('.maplibregl-canvas').waitFor();
            await dialog.locator('.route-number').first().waitFor();
            await page.waitForLoadState('networkidle');
            const lazy=files.slice(cold).filter(f=>f.source===after);
            assert.ok(lazy.some(f=>f.path.endsWith('.js')),label+' missing dynamic JS');
            if(html===newURL) assert.ok(lazy.some(f=>f.path.endsWith('.css')),label+' missing dynamic CSS');
            await dialog.getByRole('button',{name:'關閉',exact:true}).click();
            await dialog.waitFor({state:'hidden'});
            await button('我的旅行').click();
            await page.locator('.toolbar select[aria-label="旅行排序"]').waitFor();
            await button('我的世界').click();
            await stats.first().waitFor();
            await emptyStats();
            assert.equal(documents,1,label+' unexpected navigation');
            assert.equal(await page.locator('.error-banner[role="alert"]').count(),0);
            assert.deepEqual(errors,[],label);
            console.log(label,mobile?'mobile':'desktop',elapsed+'ms',cold+' initial',lazy.length+' dynamic');
        } catch(error) {
            throw new Error(label+' '+error.message+' '+JSON.stringify(errors.slice(0,5)),{cause:error});
        } finally { await context.close(); }
    }
    try {
        await scenario('A/B control',oldURL,newURL,newURL,false,true);
        await scenario('B/A control',newURL,oldURL,oldURL,true,true);
        await scenario('A/final',oldURL,finalURL,finalURL);
        await scenario('B/bridge',newURL,bridgeURL,bridgeURL,true);
        await scenario('bridge/final',bridgeURL,finalURL,finalURL,true);
        await scenario('final/bridge',finalURL,bridgeURL,bridgeURL);
        await scenario('final/final',finalURL,finalURL,finalURL,true);
        await scenario('A/A -> final',oldURL,oldURL,finalURL);
        await scenario('B/B -> bridge',newURL,newURL,bridgeURL,true);
    } finally { await browser.close(); }
}

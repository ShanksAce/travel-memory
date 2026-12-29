// Optional Chrome suite. The runner supplies an isolated local Worker and a fresh browser profile.
import assert from 'node:assert/strict';
import { checkStartup } from './startup.mjs';
import { checkTripChoices } from './trip-choices.mjs';
import { checkFootprints, checkVisitAccounts, openTripVisits } from './footprint-ui.mjs';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';

const base = process.env.TEST_BASE_URL;
assert.equal(base, 'http://127.0.0.1:8791');
assert.ok(process.env.TRAVEL_TEST_STATE, 'Use the local test runner with --cities');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({channel:'chrome', args:['--enable-unsafe-swiftshader']});

async function fixture(page, count) {
    await page.evaluate(async n => {
        const open = indexedDB.open('travel-memory-guest', 1);
        const db = await new Promise((resolve, reject) => {
            open.onupgradeneeded = () => open.result.createObjectStore('state');
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
        });
        const trips = Array.from({length:n}, (_, i) => ({
            id:'trip-'+i, title:'旅程 #'+i, country:i%2 ? '日本' : '臺灣',
            city:i===0 ? '台南' : i===1 ? '東京' : i===n-1 && n>3 ? 'VeryLongName'.repeat(13) : '城市'+i,
            start_date:i===0 ? '2026-12-20' : i===1 ? '2026-12-19' : '2026-01-01',
            end_date:'2026-12-21', description:'', created_at:'2026-01-01T00:00:00Z'
        }));
        const tx = db.transaction('state','readwrite');
        tx.objectStore('state').put({
            data:{trips, diaries:[], itinerary:[], photos:[], places:[], tasks:[]},
            files:{}, revision:crypto.randomUUID()
        }, 'journal');
        await new Promise((resolve,reject) => {
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
        });
        db.close();
    }, count);
    await page.reload();
    await page.waitForFunction(n => Number(document.querySelectorAll('.world-stats dd')[1]?.textContent)===n, count);
}

async function measure(page, chips, count, width) {
    await page.setViewportSize({width, height:width===844 ? 390 : 840});
    const row = await chips.evaluate(async el => {
        await document.fonts.ready;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        const shown = [...el.querySelectorAll('button')].filter(button => button.offsetHeight>0);
        const more = shown.find(button => !button.hasAttribute('data-city'));
        return {
            height:el.offsetHeight, visible:shown.filter(button => button.hasAttribute('data-city')).length,
            rows:new Set(shown.map(button => button.offsetTop)).size,
            extra:Number(more?.innerText.match(/\d+/)?.[0] || 0),
            outside:document.documentElement.scrollWidth-innerWidth, cut:el.scrollWidth-el.clientWidth,
            first:shown[0]?.innerText
        };
    });
    assert.ok(row.rows===1 && row.height<=44 && row.visible<=6 && row.extra+row.visible===count &&
        row.cut<=1 && row.outside<=1 && row.first?.includes('台南') && (count<=6 || row.extra>0),
        JSON.stringify({width,count,row}));
    return row.visible;
}

async function openHiddenTrip(page, more) {
    await more.click();
    await page.locator('dialog[open] input').fill('城市498');
    // This is an in-page transition. The document can already be "networkidle"
    // while the newly mounted route map is still fetching its JS and CSP worker.
    const pending = new Set();
    const failed = [];
    page.on('request', request => {
        if (new URL(request.url()).origin===base) pending.add(request);
    });
    page.on('requestfinished', request => pending.delete(request));
    page.on('requestfailed', request => {
        if (pending.delete(request)) failed.push(request.url());
    });
    page.on('response', response => {
        if (pending.has(response.request()) && response.status()>=400) failed.push(response.url());
    });
    await Promise.all([
        // Vite also serves a ?url module. Wait for the actual worker to start.
        page.waitForEvent('worker', worker => worker.url().includes('maplibre-gl-csp-worker')),
        page.waitForEvent('requestfinished', request => {
            const url = new URL(request.url());
            return url.origin===base && url.pathname.includes('maplibre-gl-csp-worker') && !url.searchParams.has('url');
        }),
        page.locator('.route-map-panel .maplibregl-canvas').waitFor(),
        page.locator('dialog[open] section button').click()
    ]);
    assert.equal(await page.locator('.detail-title h1').innerText(), '旅程 #498');
    const deadline = Date.now()+15000;
    while (pending.size && Date.now()<deadline) await wait(25);
    assert.deepEqual([...pending].map(request => request.url()), []);
    assert.deepEqual(failed, []);
    console.log('PASS trip #498, map canvas, CSP worker and all local requests complete');
}

try {
    const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true, isMobile:true, locale:'zh-TW'});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (/ResizeObserver loop|inconsistently optimized|Hydration failed|Expected value to be of type/.test(message.text()))
            errors.push(message.text());
    });
    // Keep the actual map modules and worker. No third-party tiles are needed for this layout test.
    await page.route('https://tiles.openfreemap.org/styles/liberty', route => route.fulfill({
        json:{version:8,sources:{},layers:[{id:'ground',type:'background',paint:{'background-color':'#93bfea'}}]}
    }));
    await page.goto(base+'/');
    await page.locator('.world-stats dd').first().waitFor();
    const chips = page.locator('.world-hero .place-chips');
    const more = chips.locator('[aria-haspopup]');
    await fixture(page,0);
    assert.equal(await chips.count(),0);
    for (const count of [1,2,3,9,12,50,100,500]) {
        await fixture(page,count);
        const visible = [];
        for (const width of [320,375,390,600,667,844,1262,1440,1920])
            visible.push(await measure(page,chips,count,width));
        console.log('PASS single row and exact counts',count,visible.join('/'));
    }
    await page.setViewportSize({width:320,height:650});
    const summary = page.locator('.country-footprints details summary');
    await summary.click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth-innerWidth),0);
    assert.ok(await page.locator('.country-trips').evaluate(el => el.scrollHeight>el.clientHeight));
    await summary.click();
    for (const language of ['zh-Hans','en','ja','ko','zh-Hant']) {
        await page.context().addCookies([{url:base,name:'travel_language',value:language}]);
        await page.reload();
        await chips.waitFor();
        for (const width of [320,844,1440]) await measure(page,chips,500,width);
        await page.setViewportSize({width:320,height:568});
        // The manager lists visits, while city chips show unique cities.
        await openTripVisits(page);
        const rows=page.locator('li:has(h2)');
        assert.equal(await rows.count(),40);
        await page.locator('ul:has(li h2) + button').click();
        assert.equal(await rows.count(),80);
        const search=page.locator('input[type=search]');
        await search.fill('VeryLongName');
        assert.equal(await rows.count(),1);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
        await search.fill('Tokyo');
        assert.equal(await rows.count(),1);
        await page.locator('section[aria-labelledby="visits-title"] > button.text-button').click();
        await page.locator('.page-heading .trip-footprints-link').waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
        await page.locator('.site-links button').first().click();
        await chips.waitFor();
        await more.click();
        const dialog = page.locator('dialog[open]');
        await dialog.waitFor();
        const input = dialog.locator('input[type=search]');
        assert.equal(await dialog.locator('h3').count(),2);
        const results = dialog.locator('section button');
        assert.equal(await results.count(),500);
        assert.ok(await dialog.evaluate(el => el.scrollWidth<=el.clientWidth+1 &&
            el.lastElementChild.scrollHeight>el.lastElementChild.clientHeight));
        await input.fill('notfound123');
        await dialog.getByRole('status').waitFor();
        await input.fill('VeryLongName');
        assert.equal(await results.count(),1);
        assert.ok(await dialog.evaluate(el => el.lastElementChild.scrollWidth<=el.lastElementChild.clientWidth+1));
        await input.fill('Tokyo');
        assert.equal(await results.count(),1);
        if (language==='ja') await dialog.locator('header button').click();
        else {
            await page.keyboard.press('Escape');
            if (await dialog.isVisible()) {
                assert.equal(await input.inputValue(),'');
                await page.keyboard.press('Escape');
            }
        }
        await dialog.waitFor({state:'hidden'});
        console.log('PASS', language, 'city search, grouping, scroll and close');
    }
    await openHiddenTrip(page,more);
    await page.context().close();
    assert.deepEqual(errors,[]);
    await checkFootprints(browser,base);
    await checkVisitAccounts(browser,base);
    await checkTripChoices(browser,base);
    await checkStartup(browser,base);
} finally {
    await browser.close();
}

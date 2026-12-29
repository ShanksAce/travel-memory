// Exercise the public UI with a disposable profile. The caller owns the local browser and server.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The same route is used by the multilingual stress test and both guest/account journeys.
export async function openTripVisits(page) {
    await page.locator('.world-stats dd').first().waitFor();
    assert.equal(await page.locator('.visit-actions, .trip-footprints-link').count(),0);
    await page.locator('.site-links button').nth(1).click();
    const entry=page.locator('.page-heading .trip-footprints-link');
    await entry.click();
    await page.locator('#visits-title').waitFor();
}

export async function checkFootprints(browser, base, capture=async()=>{}) {
    const page=await browser.newPage({viewport:{width:375,height:812},hasTouch:true,locale:'zh-TW'});
    const errors=[];
    const observe=p=>{
        p.setDefaultTimeout(15000);
        p.on('pageerror',error=>errors.push(error.message));
        return p.route('https://tiles.openfreemap.org/styles/liberty', route=>route.fulfill({
            json:{version:8,sources:{},layers:[{id:'ground',type:'background',paint:{'background-color':'#93bfea'}}]}
        }));
    };
    await observe(page);
    const button=(name,p=page)=>p.getByRole('button',{name,exact:true}).first();
    const rows=page.locator('li:has(h2)');
    const dialog=page.locator('dialog.form-dialog[open]');
    const save=async()=>{
        await dialog.locator('button.primary').click();
        await dialog.waitFor({state:'hidden'});
    };
    const add=async(country,city,date,linked=false)=>{
        await button('新增足跡').click();
        await dialog.waitFor();
        const trip=dialog.locator('select[name=trip_id]');
        if (await trip.count()) assert.equal(await trip.inputValue(),'');
        if (linked) {
            await trip.selectOption({index:1});
            assert.equal(await dialog.locator('input[name=city]').inputValue(),'東京');
        }
        await dialog.locator('input[name=country]').fill(country);
        await dialog.locator('input[name=city]').fill(city);
        if (date) await dialog.locator('[name=date]').fill(date);
        await save();
    };
    const stats=async(expected,p=page)=>{
        await p.waitForFunction(values=>values.every((value,i)=>
            document.querySelectorAll('.world-stats dd')[i]?.textContent===String(value)),expected);
    };
    const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const readJournal=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
        const open=indexedDB.open('travel-memory-guest',1);
        open.onerror=()=>reject(open.error);
        open.onsuccess=()=>{
            const db=open.result;
            const read=db.transaction('state').objectStore('state').get('journal');
            read.onsuccess=()=>{resolve(read.result.data);db.close();};
            read.onerror=()=>reject(read.error);
        };
    }));
    try {
        await page.goto(base+'/');
        await stats([0,0,0,0,0]);
        const directActions=page.getByRole('button',{name:/^(新增足跡|管理足跡|旅行足跡)$/});
        assert.equal(await directActions.count(),0);
        await openTripVisits(page);
        assert.equal(await button('返回我的旅行').count(),1);
        await add('法國','巴黎','2019-01-02');
        await page.reload();
        await stats([1,1,0,0,0]);
        await noOverflow();
        await capture(page,'hero');
        const chip=page.locator('.world-hero button[data-city]:visible').first();
        await chip.click();
        await rows.first().waitFor();
        assert.equal(await rows.count(),1);
        await rows.getByRole('button',{name:/編輯足跡/}).click();
        await dialog.locator('input[name=date]').fill('2019-02-01');
        await save();
        await rows.getByText('2019-02-01').waitFor();
        await add('法國','巴黎','2020-03-01');
        assert.equal(await rows.count(),2);
        await button('返回我的世界').click();
        await stats([1,1,0,0,0]);
        // Exercise the globe when the only pin would otherwise be behind it.
        const globe=page.locator('.world-visual-3d canvas');
        await globe.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        await globe.click();
        await rows.first().waitFor();
        await button('返回我的世界').click();
        await button('2D').click();
        await page.locator('.world-visual path.leaflet-interactive').first().click();
        await rows.first().waitFor();
        assert.equal(await rows.count(),2);
        await rows.filter({hasText:'2020-03-01'}).getByRole('button',{name:/刪除足跡/}).click();
        await button('確定刪除').click();
        await page.locator('dialog[open]').waitFor({state:'hidden'});
        assert.equal(await rows.count(),1);
        const journal=await readJournal();
        assert.equal(journal.trips.length,0);
        assert.deepEqual(journal.places.map(p=>[p.trip_id,p.date]),[['','2019-02-01']]);
        console.log('PASS standalone add, reload, chip, 2D pin, repeated city, edit and selective delete');
        const [download]=await Promise.all([page.waitForEvent('download'),button('匯出備份').click()]);
        const buffer=readFileSync(await download.path());
        const fresh=await browser.newPage();
        await observe(fresh);
        try {
            await fresh.goto(base+'/settings');
            // Server-rendered settings buttons can appear before hydration.
            await fresh.waitForLoadState('networkidle');
            await button('資料管理',fresh).click();
            await fresh.locator('input[name=backup]').waitFor();
            for(const message of ['已新增 1 筆獨立足跡。','這份備份已還原過。']){
                await fresh.locator('input[name=backup]').setInputFiles({name:'one.tmbackup',mimeType:'application/octet-stream',buffer});
                await button('還原備份',fresh).click();
                await fresh.getByText(message,{exact:true}).waitFor();
            }
            await fresh.goto(base+'/');
            await stats([1,1,0,0,0],fresh);
            await openTripVisits(fresh);
            await fresh.locator('li time').filter({hasText:'2019-02-01'}).first().waitFor();
            assert.equal(await fresh.locator('li h2').count(),1);
            console.log('PASS standalone-only export, fresh profile restore and duplicate protection');
        } finally { await fresh.context().close(); }
        await page.goto(base+'/demo/tokyo');
        await button('另存為我的行程').click();
        await page.locator('.daily-date select').waitFor();
        await page.locator('.route-map-panel .maplibregl-canvas').waitFor();
        assert.deepEqual(await page.locator('.detail-tabs button').allTextContents(),['旅行時間軸','每日行程','旅行相簿','心情日記']);
        assert.equal(await directActions.count(),0);
        await page.waitForLoadState('networkidle');
        await button('我的世界').click();
        await stats([2,2]);
        await button('我的旅行').click();
        const entry=page.locator('.page-heading .trip-footprints-link');
        await entry.waitFor();
        assert.equal(await entry.innerText(),'旅行足跡');
        assert.equal(await directActions.count(),1);
        const filter=page.locator('.toolbar .segmented');
        const search=page.locator('.toolbar .search-box input');
        await filter.getByRole('button',{name:'回憶收藏'}).click();
        await search.fill('東京');
        await noOverflow();
        await capture(page,'trips');
        await entry.click();
        await add('韓國','首爾',null,true);
        await button('返回我的旅行').click();
        await entry.waitFor();
        assert.equal(await filter.locator('.on').innerText(),'回憶收藏');
        assert.equal(await search.inputValue(),'東京');
        console.log('PASS single trips entry, no direct home or trip actions and filters preserved on return');
        await button('我的世界').click();
        await stats([3,3]);
        await openTripVisits(page);
        await add('日本','Tokyo','2020-02-01');
        await button('我的世界').click();
        await stats([3,3]);
        await page.locator('.country-heading select').selectOption('JP');
        await button('1 筆獨立足跡').click();
        await rows.first().waitFor();
        assert.equal(await rows.count(),1);
        await button('返回我的世界').click();
        await openTripVisits(page);
        await page.locator('select[aria-label="足跡篩選"]').selectOption('linked');
        assert.equal(await rows.count(),2);
        await page.locator('input[type=search]').fill('東京・城市漫遊');
        assert.equal(await rows.count(),2);
        await page.locator('input[type=search]').fill('');
        await page.locator('select[aria-label="足跡篩選"]').selectOption('all');
        await add('德國','柏林','2099-06-01');
        await rows.getByText('尚未到訪').waitFor();
        assert.equal(await rows.count(),5);
        await noOverflow();
        await capture(page,'manager');
        await rows.filter({hasText:'首爾'}).getByRole('button',{name:'東京・城市漫遊'}).click();
        await page.locator('.route-map-panel .maplibregl-canvas').waitFor();
        await page.locator('.detail-tabs').getByText('旅行時間軸').click();
        await page.locator('.memory-day .place-chips').filter({hasText:'首爾'}).first().waitFor();
        assert.equal(await page.locator('.memory-day .place-chips').filter({hasText:'巴黎'}).count(),0);
        await page.locator('.detail-title [aria-label="刪除紀錄"]').click();
        await button('確定刪除').click();
        await page.locator('dialog[open]').waitFor({state:'hidden'});
        await button('我的世界').click();
        await stats([2,2,0,0,0]);
        const remaining=await readJournal();
        assert.equal(remaining.trips.length,0);
        assert.deepEqual(remaining.places.map(p=>p.city).sort(),['巴黎','Tokyo','柏林'].sort());
        assert.deepEqual(errors,[]);
        console.log('PASS four tabs, linked overseas visit, timeline, filters, future date and independent visits after trip deletion');
    } finally { await page.context().close(); }
}

// Both accounts and the journal are fixtures created by the isolated local runner.
export async function checkVisitAccounts(browser,base) {
    assert.equal(base,'http://127.0.0.1:8791');
    assert.ok(process.env.TRAVEL_TEST_STATE);
    const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-TW'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(15000);
    const api=page.context().request;
    const login=async user=>{
        const response=await api.post(base+'/api/auth/login',{data:{
            email:user+'@travel-memory.test',password:'integration-test-password'
        }});
        assert.equal(response.status(),200);
    };
    const data=async()=>{
        const response=await api.get(base+'/api/data');
        assert.equal(response.status(),200);
        return response.json();
    };
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    try {
        await page.goto(base+'/');
        await openTripVisits(page);
        await button('新增足跡').click();
        const dialog=page.locator('dialog.form-dialog[open]');
        await dialog.locator('input[name=country]').fill('法國');
        await dialog.locator('input[name=city]').fill('巴黎');
        await dialog.locator('button.primary').click();
        await dialog.waitFor({state:'hidden'});
        await login('integration');
        const initial=await data();
        // Delay only the first authenticated read, never replay a write or import.
        const endpoint=base+'/api/data';
        let reads=0;
        await page.route(endpoint, async route=>{
            assert.equal(route.request().method(),'GET');
            if (++reads===1) {
                await new Promise(resolve=>setTimeout(resolve,7000));
                await route.abort().catch(()=>{});
            } else await route.continue();
        });
        await page.reload({waitUntil:'domcontentloaded'});
        const upload=button('匯入我的帳號');
        await upload.waitFor();
        await page.unrouteAll({behavior:'wait'});
        assert.equal(reads,2);
        assert.equal(await page.locator('.error-banner').count(),0);
        assert.deepEqual(await data(),initial);
        console.log('PASS one stalled signed-in read retries once without importing the guest journal');
        // Change the shared session without refreshing the first tab.
        await login('b');
        const other=await data();
        const response=page.waitForResponse(r=>r.url()===base+'/api/actions');
        await upload.click();
        assert.equal((await response).status(),409);
        await page.getByRole('alert').filter({hasText:'帳號已切換，請重新整理頁面。'}).waitFor();
        assert.deepEqual(await data(),other);
        await login('integration');
        assert.deepEqual(await data(),initial);
        await page.reload();
        await upload.click();
        await page.getByText('已匯入 1 筆訪客紀錄。',{exact:true}).waitFor();
        const after=await data();
        assert.deepEqual(after.trips,initial.trips);
        assert.equal(after.places.length,initial.places.length+1);
        assert.equal(after.places.filter(p=>!p.trip_id&&p.city==='巴黎').length,1);
        await page.reload();
        await openTripVisits(page);
        await page.locator('select[aria-label="足跡篩選"]').selectOption('solo');
        await page.locator('li h2').filter({hasText:'巴黎'}).waitFor();
        assert.equal(await upload.count(),0);
        await page.locator('select[aria-label="足跡篩選"]').selectOption('linked');
        const original=initial.places.find(p=>p.name==='Alpha');
        assert.ok(original);
        await page.locator('li').filter({hasText:'Alpha'}).getByRole('button',{name:/編輯足跡/}).first().click();
        assert.equal(await dialog.locator('select[name=trip_id]').inputValue(),original.trip_id);
        await dialog.locator('button.primary').click();
        await dialog.waitFor({state:'hidden'});
        assert.deepEqual((await data()).places.find(p=>p.id===original.id),original);
        assert.deepEqual(errors,[]);
        console.log('PASS changed session blocks stale import, retry saves one standalone visit and preserves legacy name');
    } finally {await page.context().close();}
}

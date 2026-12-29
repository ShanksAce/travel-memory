// Run only against the local test Worker. Each browser context owns a disposable guest journal.
import assert from 'node:assert/strict';

function trip(id,country,city,month) {
    return {id,country,city,title:'旅行 '+id,start_date:month+'-01',end_date:month+'-03',
        description:'',created_at:month+'-01T00:00:00Z'};
}

// Deliberately unordered. The old trip owns the actual pin, the newer one the latest visit.
const tokyo=[trip('old','JP','Tokyo','2020-02'),trip('next','日本','東京','2099-03'),
    trip('recent','日本','東京','2024-05')];
const visits=['01','02'].map(day=>({
    id:'visit-'+day,trip_id:'old',name:'東京',country:'日本',city:'東京都',
    date:'2020-02-'+day,lat:35.68,lng:139.65
}));

async function seed(page,trips,places) {
    await page.evaluate(async data=>{
        const request=indexedDB.open('travel-memory-guest',1);
        const db=await new Promise((resolve,reject)=>{
            request.onsuccess=()=>resolve(request.result);
            request.onerror=()=>reject(request.error);
        });
        const tx=db.transaction('state','readwrite');
        tx.objectStore('state').put({data,files:{},revision:crypto.randomUUID()},'journal');
        await new Promise((resolve,reject)=>{
            tx.oncomplete=resolve;
            tx.onabort=()=>reject(tx.error);
        });
        db.close();
    },{trips,places,photos:[],diaries:[],tasks:[],itinerary:[]});
    await page.reload();
    await page.locator('.world-hero button[data-city]').first().waitFor();
}

// Observe the labels actually painted in the same frame, without exposing app internals.
async function checkNearbyCities(page) {
    await page.addInitScript(()=>{
        const proto=CanvasRenderingContext2D.prototype;
        const {clearRect,fillText}=proto;
        proto.clearRect=function(...args) {
            if (this.canvas.matches?.('.world-visual-3d canvas')) this.canvas.globeLabels=[];
            return clearRect.apply(this,args);
        };
        proto.fillText=function(name,x,y,...args) {
            if (this.canvas.globeLabels) {
                const m=this.measureText(name);
                this.canvas.globeLabels.push({name,left:x-m.actualBoundingBoxLeft,right:x+m.actualBoundingBoxRight,
                    top:y-m.actualBoundingBoxAscent,bottom:y+m.actualBoundingBoxDescent});
            }
            return fillText.call(this,name,x,y,...args);
        };
    });
    const cities=[
        ['日本','東京'],['澳洲','雪梨'],['香港','香港'],['台灣','台南'],
        ['中國','廣州'],['中國','上海'],['美國','舊金山'],['義大利','羅馬'],
        ['中國','三亞'],['冰島','雷克雅維克'],['巴西','里約熱內盧'],['法國','巴黎']
    ];
    const journeys=cities.map(([country,city],i)=>trip(city,country,city,(2025-i)+'-06'));
    await page.context().addCookies([{url:page.url(),name:'travel_theme',value:'night'}]);
    await seed(page,[...journeys,trip('earlier','日本','東京','2010-04')],[]);
    assert.equal(await page.locator('.world-stats dd').nth(2).innerText(),'13');
    assert.equal(await page.locator('.world-stats dd').nth(1).innerText(),'12');
    const globe=page.locator('.world-visual-3d canvas');
    const positions=async stage=>{
        const labels=await globe.evaluate(async canvas=>{
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            return canvas.globeLabels ?? [];
        });
        const points={};
        for (const city of ['廣州','香港']) {
            const box=labels.find(b=>b.name===city);
            assert.ok(box,stage+' missing '+city);
            const {left,right,top,bottom}=box;
            for (const other of labels) if (other!==box)
                assert.ok(right<=other.left || left>=other.right || bottom<=other.top || top>=other.bottom,
                    stage+' overlap: '+city+' / '+other.name);
            points[city]={x:(left+right)/2,y:(top+bottom)/2};
        }
        return points;
    };
    for (const width of [320,430,1262]) {
        await page.setViewportSize({width,height:1340});
        const initial=await positions(width+' initial');
        const recent=page.locator('button[data-city]:visible');
        assert.equal(await recent.first().innerText(),'東京');
        if (width===1262) assert.equal(await recent.count(),6);
        const capture=async prefix=>{
            if (process.env.TRAVEL_GLOBE_SCREENSHOTS!=='1') return;
            const top=await page.locator('.world-visual-3d').boundingBox();
            const bottom=await page.locator('.world-stats').boundingBox();
            await page.screenshot({path:prefix+'-'+width+'.png',clip:{
                x:0,y:top.y,width,height:bottom.y+bottom.height-top.y+18
            }});
        };
        await capture('globe');
        await globe.press('ArrowRight');
        const turned=await positions(width+' rotated');
        assert.notDeepEqual(turned,initial);
        await globe.press('=');
        assert.notDeepEqual(await positions(width+' zoomed'),turned);
        await page.getByRole('button',{name:'重設地球視角'}).click();
        assert.deepEqual(await positions(width+' reset'),initial);
        await globe.press('ArrowLeft');
        await positions(width+' west');
        await globe.press('ArrowRight');
        for (let i=0;i<4;i++) await globe.press('=');
        await positions(width+' South China close-up');
        await capture('zoom');
        for (const city of ['廣州','香港']) {
            const points=await positions(width+' tap '+city);
            await globe.tap({position:points[city]});
            assert.equal(await page.locator('.detail-title h1').innerText(),'旅行 '+city);
            await page.locator('.route-map-panel .maplibregl-canvas').waitFor();
            await page.getByRole('button',{name:'我的世界',exact:true}).click();
            await globe.waitFor();
        }
    }
    console.log('PASS Guangzhou and Hong Kong labels stay separate and open their own trips on mobile and desktop');

    // Check the inset focus ring after rotation, across the stacked-controls breakpoint and on desktop.
    for (const [width,height] of [[430,932],[814,430],[932,430],[667,375],[520,780],[521,780],[430,932],[1262,810],[1920,1080]]) {
        await page.setViewportSize({width,height});
        await globe.press('ArrowRight');
        await globe.press('ArrowLeft');
        await positions(width+'×'+height);
        const layout=await globe.evaluate(canvas=>{
            const rect=selector=>canvas.parentElement.querySelector(selector).getBoundingClientRect();
            const box=canvas.getBoundingClientRect(), credit=rect('.flight-map-credit'), bar=rect('.globe-controls');
            const header=document.querySelector('.site-header').getBoundingClientRect();
            return {
                focus:canvas.matches(':focus-visible') && parseFloat(getComputedStyle(canvas).outlineWidth)>0,
                gap:bar.left-credit.right,
                inset:Math.min(credit.left-box.left,box.right-bar.right,box.bottom-credit.bottom,box.bottom-bar.bottom),
                below:Math.min(credit.top,bar.top)>=box.bottom-1,
                fits:box.height+header.height<=innerHeight+1,
                overflow:document.documentElement.scrollWidth-innerWidth
            };
        });
        const detail=JSON.stringify({width,height,...layout});
        assert.ok(layout.focus && layout.gap>0 && layout.fits && layout.overflow<=1,detail);
        assert.ok(width<=520 ? layout.below : layout.inset>=12,detail);
    }
    console.log('PASS globe credit and controls clear the focus ring in portrait, landscape and desktop layouts');
}

export async function checkTripChoices(browser,base) {
    assert.equal(base,'http://127.0.0.1:8791');
    assert.ok(process.env.TRAVEL_TEST_STATE);
    const page=await browser.newPage({viewport:{width:320,height:650},hasTouch:true,locale:'zh-TW'});
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://tiles.openfreemap.org/styles/liberty',route=>route.fulfill({
        json:{version:8,sources:{},layers:[{id:'ground',type:'background',paint:{'background-color':'#93bfea'}}]}
    }));
    const chooser=page.locator('dialog[open][aria-labelledby="city-trips-title"]');
    const chips=page.locator('.world-hero .place-chips');
    const city=chips.locator('button[data-city]:visible').filter({hasText:'東京'});
    const choices=chooser.locator('button[data-trip-id]');
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    const assertChoices=async mixed=>{
        await chooser.waitFor();
        assert.deepEqual(await choices.evaluateAll(items=>items.map(el=>el.dataset.tripId)),['next','recent','old']);
        assert.equal(await chooser.locator('button[data-independent]').count(),mixed?1:0);
        assert.ok(await chooser.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        for(const t of tokyo) {
            const label=await chooser.locator('[data-trip-id="'+t.id+'"]').innerText();
            assert.ok(label.includes(t.title),label);
            assert.ok(label.replace(/\D/g,'').includes(t.start_date.replaceAll('-','')),label);
        }
    };
    const cancel=async()=>{
        await page.keyboard.press('Escape');
        await chooser.waitFor({state:'hidden'});
        assert.equal(await page.locator('.detail-title').count(),0);
    };
    const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    try {
        await page.goto(base+'/');
        await page.locator('.world-stats dd').first().waitFor();
        await seed(page,tokyo,visits);
        assert.equal(await chips.locator('button[data-city]').count(),1);
        assert.equal(await page.locator('.world-stats dd').nth(1).innerText(),'1');
        assert.equal(await city.innerText(),'東京');
        assert.equal(await page.locator('.world-stats dd').nth(2).innerText(),'2');
        await city.click();
        await assertChoices(false);
        await cancel();

        // Orthographic Tokyo position in the default gallery orientation.
        const globe=page.locator('.world-visual-3d canvas');
        const atTokyo=await globe.evaluate(async canvas=>{
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
            const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(w,h)*.46;
            const rad=Math.PI/180,lat=35.68*rad,dx=(139.65-115)*rad,v=23*rad;
            return {x:w/2+r*Math.cos(lat)*Math.sin(dx),
                y:h/2-r*(Math.sin(lat)*Math.cos(v)-Math.cos(lat)*Math.cos(dx)*Math.sin(v))};
        });
        await globe.click({position:atTokyo});
        await assertChoices(false);
        await cancel();
        await button('2D').click();
        await page.locator('.world-visual .maplibregl-canvas').waitFor();
        await page.locator('.world-visual path.leaflet-interactive').click();
        await assertChoices(false);
        await chooser.locator('[data-trip-id="old"]').click();
        await page.locator('.route-map-panel .maplibregl-canvas').waitFor();
        assert.equal(await page.locator('.detail-title h1').innerText(),'旅行 old');
        await page.waitForLoadState('networkidle');
        console.log('PASS Tokyo chip, globe and map choose the older trip without duplicate visits or future counts');

        const trips=[trip('osaka','日本','大阪','2021-04'),...tokyo,
            trip('seoul','韓國','首爾','2022-06'),trip('paris','法國','巴黎','2023-01')];
        const extra=Array.from({length:12},(_,i)=>({id:'extra-'+i,trip_id:'',country:'臺灣',
            city:'小城'+i,name:'小城'+i,date:'2019-04-02',lat:0,lng:0}));
        await seed(page,trips,[...visits,...extra,{...visits[0],id:'solo',trip_id:'',date:'2020-03-01'}]);
        await chips.locator('button[aria-haspopup]:not([data-city])').click();
        const all=page.locator('dialog[open][aria-labelledby="cities-title"]');
        await all.locator('input').fill('Tokyo');
        assert.equal(await all.locator('section button span').innerText(),'東京');
        await all.locator('section button').click();
        await assertChoices(true);
        await chooser.locator('[data-independent]').click();
        await page.locator('#visits-title').waitFor();
        assert.equal(await page.locator('select[aria-label="足跡篩選"]').inputValue(),'solo');
        assert.equal(await page.locator('li h2').count(),1);
        assert.ok((await page.locator('li h2').innerText()).includes('東京都'));
        await button('返回我的世界').click();
        await button('我的旅行').click();
        const sort=page.locator('.toolbar select[aria-label="旅行排序"]');
        const order=async expected=>assert.deepEqual(
            await page.locator('.trip-card .trip-info h3').allTextContents(),expected.map(id=>'旅行 '+id));
        assert.equal(await sort.inputValue(),'date');
        await order(['next','recent','paris','seoul','osaka','old']);
        await sort.selectOption('region');
        await order(['next','recent','old','osaka','paris','seoul']);
        await noOverflow();
        await page.locator('.toolbar .segmented').getByRole('button',{name:'回憶收藏'}).click();
        await order(['recent','old','osaka','paris','seoul']);
        const search=page.locator('.toolbar .search-box input');
        await search.fill('旅行 o');
        await order(['osaka','old']);
        await search.fill('');
        await page.setViewportSize({width:1262,height:810});
        await noOverflow();
        await sort.selectOption('date');
        await order(['recent','paris','seoul','osaka','old']);
        await page.setViewportSize({width:320,height:568});
        const many=Array.from({length:60},(_,i)=>({
            ...trip('extra'+i,'日本','東京',String(1960+i)+'-06'),
            title:i===59?'Trip'.repeat(40):'東京 '+i
        }));
        await seed(page,many,[]);
        assert.equal(await city.innerText(),'東京');
        assert.equal(await page.locator('.world-stats dd').nth(2).innerText(),'60');
        await city.click();
        await chooser.waitFor();
        assert.equal(await choices.count(),60);
        assert.ok(await chooser.evaluate(el=>el.clientWidth>=el.scrollWidth-1 && el.clientHeight<=innerHeight));
        await choices.last().scrollIntoViewIfNeeded();
        assert.ok(await choices.last().evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
        await cancel();
        console.log('PASS independent records stay in the selected city and 60 trips fit in a scrollable picker');
        await checkNearbyCities(page);
        assert.deepEqual(errors,[]);
        console.log('PASS mixed city choices, alias grouping, date and region ordering, filters, search and narrow screens');
    } finally {
        await page.context().close();
    }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { tokyoCopy, tokyoTrip, tokyoStops } from '../lib/tokyo-demo.ts';
import { messages } from '../lib/messages.ts';
import { continents } from '../lib/world-routes.ts';
import { locatedFootprint } from '../lib/footprints.ts';
import { worldOverview,tripInput } from '../lib/model.ts';
import { sampleCopy, sampleStart, latestSampleStart, sampleDuration, cities, samples } from '../lib/trip-samples.ts';
import { emptyData, itineraryInput, stats, status } from '../lib/model.ts';

test('Guest and account copies share 18 stops and cross year boundaries without adding visits',()=>{
    const request={start:'2026-12-31',copyId:crypto.randomUUID()};
    const guest=tokyoCopy(request,'guest'), account=tokyoCopy(request,crypto.randomUUID());
    assert.equal(guest.trip.end_date,'2027-01-04');
    assert.equal(guest.stops.length,18);
    assert.deepEqual(guest.stops.map(s=>s.title),account.stops.map(s=>s.title));
    assert.deepEqual([...new Set(account.stops.map(s=>s.date))],['2026-12-31','2027-01-01','2027-01-02','2027-01-03','2027-01-04']);
    for(const {trip,stops} of [guest,account]) {
        assert.equal(new Set(stops.map(s=>s.id)).size,18);
        assert.ok(stops.every(stop=>stop.trip_id===trip.id && stop.id.length<=100 && itineraryInput.safeParse(stop).success));
        assert.deepEqual(stats({...emptyData,trips:[trip],itinerary:stops},'2026-12-13'),stats(emptyData,'2026-12-13'));
    }
    assert.equal(tokyoCopy(request,'guest').trip.id,guest.trip.id);
    assert.notEqual(guest.trip.id,account.trip.id);
    assert.notEqual(guest.trip.id,tokyoTrip.id);
});
test('Each preview stop has a label in all five interface languages',()=>{
    for(const stop of tokyoStops) {
        const translations=messages[stop.title];
        assert.equal(translations?.length,4,stop.title);
        assert.ok(translations.every(value=>typeof value==='string' && value.trim()));
    }
});
test('A template needs an explicit valid save and shifts dates over leap day',()=>{
    const copyId=crypto.randomUUID();
    assert.throws(()=>tokyoCopy(undefined,'guest'));
    assert.throws(()=>tokyoCopy({start:'2026-02-29',copyId},'guest'));
    assert.equal(tokyoCopy({start:'2028-02-28',copyId},'guest').trip.end_date,'2028-03-03');
});

test('Only the Seoul presentation defaults to Jan 5–7 and keeps all linked dates', () => {
    const now = '2026-12-26';
    assert.equal(sampleStart('seoul', now), '2026-12-25');
    for (const city of cities.filter(city => city !== 'seoul')) {
        assert.equal(sampleStart(city, now, true), sampleStart(city, now));
    }
    const start = sampleStart('seoul', now, true);
    assert.equal(start, '2027-01-05');
    for (const owner of ['guest', crypto.randomUUID()]) {
        const { trip, stops, photos, diaries } = sampleCopy({ city: 'seoul', start, copyId: crypto.randomUUID() }, owner);
        assert.equal(trip.end_date, '2027-01-07');
        assert.equal(status(trip, '2027-01-06'), '旅行中');
        assert.deepEqual([...new Set(stops.map(s => s.date))], ['2027-01-05', '2027-01-06', '2027-01-07']);
        for (const entry of [...photos, ...diaries]) {
            assert.equal(stops.find(s => s.id === entry.stop_id)?.date, entry.date);
        }
        const manual = sampleCopy({ city: 'seoul', start: '2027-02-02', copyId: crypto.randomUUID() }, owner);
        assert.equal(manual.trip.start_date, '2027-02-02');
    }
});

test('Seven continents cover every template once, with variable-length routes and localized labels',()=>{
    const keys=Object.values(continents).flat();
    assert.equal(Object.keys(continents).length,7);
    assert.equal(keys.length,21);
    assert.deepEqual(keys.sort(),[...cities].sort());
    const expected={"tokyo":5,"tainan":2,"hongkong":4,"kl":4,"seoul":3,"sf":4,"la":6,"nyc":7,"reyk":10,"paris":5,"london":6,"bcn":4,"rome":5,"beijing":5,"sanya":5,"sh":4,"gz":3,"cairo":5,"rio":5,"syd":5,"aq":11};
    let total=0;
    for(const city of cities){
        const payload={city,start:'2028-02-28',copyId:crypto.randomUUID()};
        const guest=sampleCopy(payload,'guest'),account=sampleCopy(payload,crypto.randomUUID());
        assert.notEqual(guest.trip.id,account.trip.id);
        assert.deepEqual(guest.stops.map(s=>s.title),account.stops.map(s=>s.title));
        const count=expected[city];
        assert.equal(sampleDuration(city),count);
        const dates=Array.from({length:count},(_,i)=>new Date(Date.UTC(2028,1,28+i)).toISOString().slice(0,10));
        assert.equal(account.trip.end_date,dates.at(-1));
        assert.deepEqual([...new Set(account.stops.map(s=>s.date))],dates);
        assert.equal(sampleCopy({...payload,start:latestSampleStart(city)},'guest').trip.end_date,'9999-12-31');
        assert.throws(()=>sampleCopy({...payload,start:'9999-12-31'},'guest'));
        for(const item of [...account.photos,...account.diaries]){
            const linked=account.stops.find(s=>s.id===item.stop_id);
            assert.equal(linked?.date,item.date);
        }
        assert.ok(tripInput.safeParse(account.trip).success);
        const overview=worldOverview({...emptyData,trips:[account.trip]},'2028-03-01');
        assert.ok(locatedFootprint(overview.cities[0]),city);
        for(const day of dates){
            const stops=account.stops.filter(s=>s.date===day);
            assert.ok(stops.length>=2);
            assert.equal(stops[0].transport_mode,'');
            assert.ok(stops.slice(1).every((s,i)=>s.time>stops[i].time));
        }
        for(const s of account.stops){
            assert.ok(s.id.length<=100 && itineraryInput.safeParse(s).success,s.title);
            assert.ok(s.note && Number.isFinite(s.lat) && Number.isFinite(s.lng));
        }
        for(const label of [samples[city].title,samples[city].city,...account.stops.map(s=>s.title)]){
            assert.equal(messages[label]?.length,4,label);
        }
        total+=account.stops.length;
    }
    assert.equal(total,303);
    assert.throws(()=>sampleCopy({city:'unknown',start:'2027-01-05',copyId:crypto.randomUUID()},'guest'));
});

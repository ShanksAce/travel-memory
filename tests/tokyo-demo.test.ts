import test from 'node:test';
import assert from 'node:assert/strict';
import { tokyoCopy, tokyoTrip, tokyoStops } from '../lib/tokyo-demo.ts';
import { messages } from '../lib/messages.ts';
import { emptyData, itineraryInput, stats } from '../lib/model.ts';

test('Guest and account copies share 13 stops and cross year boundaries without adding visits',()=>{
    const request={start:'2026-12-31',copyId:crypto.randomUUID()};
    const guest=tokyoCopy(request,'guest'), account=tokyoCopy(request,crypto.randomUUID());
    assert.equal(guest.trip.end_date,'2027-01-02');
    assert.equal(guest.stops.length,13);
    assert.deepEqual(guest.stops.map(s=>s.title),account.stops.map(s=>s.title));
    assert.deepEqual([...new Set(account.stops.map(s=>s.date))],['2026-12-31','2027-01-01','2027-01-02']);
    for(const {trip,stops} of [guest,account]) {
        assert.equal(new Set(stops.map(s=>s.id)).size,13);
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
    assert.equal(tokyoCopy({start:'2028-02-28',copyId},'guest').trip.end_date,'2028-03-01');
});

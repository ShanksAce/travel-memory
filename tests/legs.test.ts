import test from 'node:test';
import assert from 'node:assert/strict';
import { itineraryInput, type Itinerary } from '../lib/model.ts';
import { readTransport, routeEndpoint } from '../lib/transport.ts';
import { dayStops, legChanges, reorderDay } from '../lib/legs.ts';

const day = '2026-12-13';
const tomorrow = '2026-12-14';
function stop(id: string, time: string, date = day): Itinerary {
    return {
        id, trip_id: 'trip', title: id, date, time, category: '景點', cost: 0,
        note: 'station note', lat: 35, lng: 139, transport_mode: '步行', transport_minutes: 12,
    };
}
test('Moving a block preserves its internal leg, archives changed legs and never rewrites the clock',()=>{
    const stops=['A','B','C','D'].map((id,i)=>stop(id,'1'+i+':00'));
    const result=reorderDay(stops,['A','B','C','D'],['C','D','A','B']);
    assert.deepEqual(dayStops(result).map(s=>s.time),['12:00','13:00','10:00','11:00']);
    assert.equal(result[1].transport_mode,'步行');
    assert.equal(result[3].transport_minutes,12);
    assert.equal(readTransport(result[0].transport_plan)?.review,true);
    assert.equal(readTransport(result[2].transport_plan)?.review,true);
    assert.throws(()=>reorderDay(stops,['A','B','C','D'],['A','B','C','E']));
    assert.throws(()=>reorderDay([...stops,stop('E','',tomorrow)],['A','B','C','D','E'],['E','A','B','C','D']));
});
const a = { ...stop('A', '09:00'), transport_mode: '', transport_minutes: null };
const b = {
    ...stop('B', '10:00'), transport_mode: '大眾運輸', transport_minutes: 20,
    transport_plan: JSON.stringify({
        source: 'manual', from: routeEndpoint({ name: 'A', lat: 35, lng: 139 }),
        to: routeEndpoint({ name: 'B', lat: 35, lng: 139 }),
        option: { label: '大眾運輸', minutes: 20, distanceMeters: 3500,
            steps: [{ label: '搭乘備註', minutes: null, detail: 'Take exit 4' }] },
    }),
};
const c = stop('C', '11:00');
const d = stop('D', '12:00');

test('Inserting a stop invalidates only the old incoming leg and keeps its previous notes', () => {
    const inserted = stop('X', '09:30');
    const edits = legChanges([a,b,c], 'X', inserted);
    assert.deepEqual([...edits.keys()], ['B']);
    const next = { ...b, ...edits.get('B') };
    assert.equal(next.transport_mode, '');
    assert.equal(next.transport_minutes, null);
    assert.equal(next.note, b.note);
    const saved = readTransport(itineraryInput.parse(next).transport_plan);
    assert.equal(saved?.review, true);
    assert.equal(saved?.option.steps[0].detail, 'Take exit 4');
    assert.equal(saved?.option.minutes, 20);
    assert.equal(saved?.option.distanceMeters, 3500);
    assert.equal(b.transport_minutes, 20);
});

test('Removing, reordering or moving coordinates resets the right neighbors, even without plans', () => {
    const stops = [a,b,c,d];
    assert.deepEqual([...legChanges(stops, b.id, null).keys()], ['C']);
    assert.deepEqual([...legChanges(stops, b.id, { time: '11:30' }).keys()], ['B','C','D']);
    assert.deepEqual([...legChanges(stops, b.id, { lat: 35.22 }).keys()], ['B','C']);
    assert.deepEqual([...legChanges(stops, b.id, { time: '09:55', note: 'new note' }).keys()], []);
    const noCoordinates = {...c, lat:null, lng:null};
    const review = legChanges([a,b,noCoordinates], b.id, null).get('C');
    assert.equal(readTransport(review?.transport_plan)?.review, true);
    assert.equal(review?.transport_minutes, null);
});

test('Changing the day checks both day boundaries, preserving unrelated legs and unset times', () => {
    const start = { ...stop('E', '08:00', tomorrow), transport_mode:'', transport_minutes:null };
    const end = stop('F', '', tomorrow);
    const edits = legChanges([a,b,c,d,start,end], b.id, { date: tomorrow });
    assert.deepEqual([...edits.keys()], ['B','C','F']);
    assert.equal(readTransport(edits.get('F')?.transport_plan)?.review, true);
    assert.deepEqual([...legChanges([a,b,c,d], b.id, {time: ''}).keys()], ['B','C']);
});

test('A previous leg with different endpoints from a legacy backup is hidden until reconfirmed', () => {
    const replacement = stop('X', '09:30');
    const reviewed = dayStops([a,b,replacement])[2];
    assert.equal(reviewed.transport_minutes, null);
    assert.equal(reviewed.transport_mode, '');
    assert.equal(readTransport(reviewed.transport_plan)?.review, true);
    const edits = legChanges([a,replacement,reviewed], b.id, {transport_mode:'開車',transport_minutes: 5});
    assert.equal(edits.get('B')?.transport_plan, '');
    assert.equal(dayStops([a,b])[1].transport_minutes, 20);
    const confirmed = legChanges([a,reviewed], b.id, b);
    assert.equal(confirmed.size, 0);
});

test('Changing only duration keeps manual instructions and unrelated edits keep archived notes', () => {
    const edits = legChanges([a,b], b.id, {transport_minutes: 24});
    const manual = readTransport(edits.get(b.id)?.transport_plan);
    assert.equal(manual?.option.steps[0].detail, 'Take exit 4');
    assert.equal(manual?.option.minutes, 24);
    const legacy = legChanges([stop('X', '09:30'),b], b.id, {
        note:'Lunch', transport_mode:'', transport_minutes:null,
    });
    assert.equal(readTransport(legacy.get(b.id)?.transport_plan)?.option.steps[0].detail, 'Take exit 4');
});

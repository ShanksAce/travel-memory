import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGuestRecord } from '../lib/guest-records.ts';
import { emptyData, type Data, type Photo } from '../lib/model.ts';

const date = '2026-11-20';
const settings = {title:'測試旅行', country:'日本', city:'東京', start_date:date, end_date:'2026-11-22'};
const stop = {date, time:'09:00', title:'第一站', category:'景點'};

function fixture() {
    const data: Data = structuredClone(emptyData);
    const files: Record<string,Blob> = {};
    const act = (action: Parameters<typeof applyGuestRecord>[2]) => applyGuestRecord(data,files,action);
    for (const id of ['one','two']) {
        data.trips.push({...settings, id, description:'', created_at:date});
        data.itinerary.push({...stop,id:'stop-'+id, trip_id:id, note:'', cost:0, sort_order:0});
        const photo:Photo = {id:'photo-'+id, trip_id:id, stop_id:'stop-'+id, date, filename:'photo.png',
            content_type:'image/png', size:3, lat:null, lng:null, city:'東京', source:'EXIF', caption:''};
        files[photo.id] = new Blob(['abc']);
        data.photos.push(photo);
    }
    return {data,files,act};
}

test('Guest edits keep legacy trip IDs and reject shrinking dates around saved stops',()=>{
    const {data,act} = fixture();
    Object.assign(data.trips[0], {trip_id:'two'});
    const update = {action:'save', entity:'trip', id:'one', trip_id:'one'} as const;
    act({...update, data:{...settings,title:'已修改'}});
    assert.equal(data.trips[0].title,'已修改');
    assert.equal(data.trips[0].created_at,date);
    assert.throws(()=>act({...update,data:{...settings,start_date:'2026-11-21'}}), /旅行日期/);
    assert.equal(data.trips[0].start_date,date);
});

test('Guest child records validate trip and stop ownership before changing files or records',()=>{
    const {data,files,act} = fixture();
    const original = structuredClone(data);
    assert.throws(()=>act({action:'delete',entity:'photo',id:'photo-one',trip_id:'two'}));
    assert.throws(()=>act({action:'save',entity:'photo',id:'photo-one',trip_id:'one',data:{date,stop_id:'stop-two'}}));
    assert.throws(()=>act({action:'save',entity:'itinerary',id:'stop-one',trip_id:'two',data:stop}));
    assert.throws(()=>act({action:'save',entity:'diary',trip_id:'one',data:{date,title:'測試',body:'回憶',mood:'開心',stop_id:'stop-two'}}));
    assert.deepEqual(data,original);
    assert.equal(files['photo-one'].size,3);
});

test('Guest station edits retain the manual order until a date change and deletion unlinks memories',()=>{
    const {data,files,act} = fixture();
    const edit = {action:'save',entity:'itinerary',trip_id:'one',id:'stop-one'} as const;
    act({...edit,data:{...stop,sort_order:5,title:'改名'}});
    assert.equal(data.itinerary[0].sort_order,0);
    act({...edit,data:{...stop,date:'2026-11-21'}});
    assert.equal(data.itinerary[0].sort_order,null);
    act({action:'save',entity:'diary',trip_id:'one',data:{date,title:'測試',body:'保留日記',mood:'開心',stop_id:'stop-one'}});
    act({action:'save',entity:'photo',trip_id:'one',id:'photo-one',data:{date,city:'東京',caption:'保留照片',stop_id:'stop-one'}});
    act({action:'delete',entity:'itinerary',trip_id:'one',id:'stop-one'});
    assert.equal(data.diaries[0].stop_id,null);
    assert.equal(data.diaries[0].body,'保留日記');
    assert.equal(data.photos[0].stop_id,null);
    assert.equal(data.photos[0].caption,'保留照片');
    assert.equal(data.photos[0].source,'EXIF');
    assert.equal(files['photo-one'].size,3);
    assert.equal(data.photos[1].stop_id,'stop-two');
});

test('Guest trip deletion removes only its own records and image blobs',()=>{
    const {data,files,act} = fixture();
    act({action:'save',entity:'place',trip_id:'one',data:{date,city:'東京',country:'日本',lat:35,lng:139,name:'東京站'}});
    const task = act({action:'save',entity:'task',trip_id:'one',data:{title:'機票'}});
    assert.ok(task.id);
    act({action:'save',entity:'task',id:task.id,trip_id:'one',data:{title:'機票',done:1}});
    assert.equal(data.tasks[0].done,1);
    act({action:'delete',entity:'trip',id:'one'});
    assert.deepEqual(data.trips.map(t=>t.id),['two']);
    assert.deepEqual(data.itinerary.map(t=>t.id),['stop-two']);
    assert.deepEqual(data.photos.map(p=>p.id),['photo-two']);
    assert.equal(data.tasks.length+data.places.length,0);
    assert.deepEqual(Object.keys(files),['photo-two']);
});

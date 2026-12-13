import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, stats, type Place } from '../lib/model.ts';
import { cities } from '../lib/cities.ts';
import { cityMatches, footprintIdentity, locatedFootprint, validLocation } from '../lib/footprints.ts';

function visit(country:string,city:string,lat=0,lng=0):Place {
    return {country,city,lat,lng,id:city,trip_id:'01',name:city,date:'2026-12-10'};
}

test('City results keep the first matching municipality and exclude stations and foreign namesakes',()=>{
    const geometry={coordinates:[139.55,35.32]};
    const properties={name:'鎌倉市',type:'city',state:'神奈川県',country:'日本',countrycode:'JP'};
    assert.deepEqual(cityMatches([
        {geometry,properties:{...properties,type:'house',name:'鎌倉'}},
        {geometry,properties:{...properties,countrycode:'US'}},
        {geometry,properties},
        {geometry:{coordinates:[139.56,35.33]},properties},
    ],'JP'),[{label:'鎌倉市 · 神奈川県 · 日本',lat:35.32,lng:139.55}]);
});

test('Tokyo in five languages keeps five visits but just one city and one country',()=>{
    const places = [
        visit('日本','東京'),visit('日本','东京'),visit(' Japan ','TOKYO'),visit('日本','東京都'),visit('일본','도쿄'),
    ];
    const mapped = places.map(locatedFootprint);
    assert.deepEqual(mapped.map(p=>p?.city),places.map(p=>p.city));
    assert.ok(mapped.every(p=>p && p.lat===35.6762 && p.lng===139.6503));
    assert.deepEqual(stats({...emptyData,places},'2026-12-13'),{cities:1,countries:1,photos:0,days:0});
    assert.equal(footprintIdentity('臺灣','臺北').key,footprintIdentity('Taiwan','Taipei').key);
    assert.equal(footprintIdentity('日本','橫濱').key,footprintIdentity('JP','Yokohama').key);
    assert.notEqual(footprintIdentity('US','Paris').key,footprintIdentity('FR','Paris').key);
});
test('Offline suggestions resolve, saved coordinates take priority and unknowns stay unpinned',()=>{
    for (const [city,country,lat,lng] of cities) {
        const point=locatedFootprint(visit(country,city));
        assert.deepEqual([point?.lat,point?.lng],[lat,lng]);
    }
    const saved=visit('日本','東京',35.6,139.5);
    assert.deepEqual(locatedFootprint(saved),saved);
    const other=visit('Ecuador','Quito',0,-78);
    assert.deepEqual(locatedFootprint(other),other);
    assert.equal(locatedFootprint(visit('Ecuador','Quito')),null);
    assert.equal(validLocation(90,10),false);
    assert.equal(validLocation(0,0),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { featured as sampleCities, sampleCopy } from '../lib/trip-samples.ts';
import { emptyData, stats, worldOverview, type Place } from '../lib/model.ts';
import { cities } from '../lib/cities.ts';
import { orderTrips, tripsByCity, cityKey, recentCities, cityMatches, footprintIdentity, footprintLabel, locatedFootprint, validLocation } from '../lib/footprints.ts';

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
    assert.deepEqual(stats({...emptyData,places},'2026-12-13'),{cities:1,countries:1,trips:0,photos:0,days:0});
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

const destination = {
    id:'01', country:'日本', city:'東京', title:'舊行程', description:'',
    start_date:'2026-12-10', end_date:'2026-12-12', created_at:'2026-11-01',
};

test('Saved trips count from departure, follow edits, and never write automatic rows to the journal',()=>{
    const data={...emptyData,trips:[destination]};
    const before=structuredClone(data);
    assert.equal(stats(data,'2026-12-09').cities,0);
    const first=worldOverview(data,'2026-12-10');
    assert.deepEqual(first.summary,{cities:1,countries:1,trips:1,days:1,photos:0});
    assert.equal(first.automatic[0].trip_id,'01');
    assert.equal(first.automatic[0].date,destination.start_date);
    assert.deepEqual(data,before);
    const changed={...data,trips:[{...destination,city:'大阪'}]};
    assert.deepEqual(worldOverview(changed,'2026-12-20').cities.map(p=>p.city),['大阪']);
    assert.equal(stats({...changed,trips:[]},'2026-12-20').cities,0);
});

test('All five saved templates resolve offline and only departed destinations appear',()=>{
    const trips=sampleCities.map(city=>sampleCopy({city,copyId:crypto.randomUUID(),start:city==='kl'?'2027-01-02':'2026-12-10'},'guest').trip);
    const data={...emptyData,trips};
    const current=worldOverview(data,'2026-12-11');
    assert.equal(current.summary.countries,4);
    assert.equal(current.summary.cities,4);
    assert.ok(!current.cities.some(p=>p.city==='吉隆坡'));
    const all=worldOverview(data,'2027-01-02');
    assert.equal(all.summary.countries,5);
    assert.equal(all.cities.length,5);
    assert.ok(all.cities.every(locatedFootprint));
    assert.deepEqual(all.cities.map(footprintLabel),['日本 · 東京','臺灣 · 台南','香港','馬來西亞 · 吉隆坡','韓國 · 首爾']);
    assert.equal(data.places.length,0);
});

test('Manual coordinates win over the city center and repeat trips keep their own history',()=>{
    const trips=[destination,{...destination,id:'02',country:'JP',city:'Tokyo',start_date:'2026-12-11'}];
    const pin=visit('Japan','東京都',35.61,139.55);
    const places=[pin,visit('日本','大阪'),{...visit('韓國','首爾'),date:'2026-12-12'}];
    const view=worldOverview({...emptyData,trips,places},'2026-12-11');
    assert.equal(view.summary.countries,1);
    assert.equal(view.summary.cities,2);
    assert.equal(view.visits.length,3);
    assert.deepEqual(view.automatic.map(p=>p.trip_id),['02']);
    assert.ok(view.cities.includes(pin));
    assert.equal(places.length,3);
});

test('Trip total excludes future trips and standalone visits, even with repeat stops and multiple cities',()=>{
    const trips=[destination,{...destination,id:'02'},{...destination,id:'03',start_date:'2027-01-01',end_date:'2027-01-04'}];
    const places=[visit('JP','Tokyo'),visit('日本','東京都'),visit('日本','大阪'),
        {...visit('日本','東京'),trip_id:''},{...visit('法國','巴黎'),trip_id:''},
        {...visit('日本','京都'),date:'2026-12-12'}, {...visit('日本','東京'),trip_id:'03'}];
    const view=worldOverview({...emptyData,trips,places},'2026-12-11');
    assert.equal(view.summary.trips,2);
    assert.equal(view.summary.cities,3);
    assert.equal(worldOverview({...emptyData,trips,places},'2027-01-01').summary.trips,3);
});

test('Different countries with identically named cities stay distinct without made-up pins',()=>{
    const trips=[{...destination,city:'Paris',country:'France'},{...destination,city:'Paris',country:'US',id:'02'}];
    const view=worldOverview({...emptyData,trips},'2026-12-12');
    assert.equal(view.summary.countries,2);
    assert.equal(view.summary.cities,2);
    assert.equal(view.cities.filter(locatedFootprint).length,1);
});

test('City labels prefer the latest visit even if the map keeps an older pin',()=>{
    const older=visit('日本','東京',35.65,139.8);
    const latest={...visit('Japan','Tokyo'),trip_id:'new',date:'2026-12-17'};
    const middle={...visit('臺灣','台南'),date:'2026-12-15'};
    const data=worldOverview({...emptyData,places:[older,middle,latest]},'2026-12-20');
    assert.equal(data.cities[0].lat,35.65);
    assert.deepEqual(recentCities(data.visits).map(p=>p.trip_id),['new','01']);
});

test('Standalone history can precede a trip and never adds travel days or hides its main destination',()=>{
    const solo = {...visit('日本','東京'),trip_id:'',id:'s1',date:'2026-10-02'};
    const repeat = {...solo,id:'s2',country:'Japan',city:'Tokyo',date:'2026-11-11'};
    const future = {...solo,id:'s3',country:'法國',city:'巴黎',date:'2027-01-01'};
    const places = [solo,repeat,future,visit('韓國','首爾')];
    const data = {...emptyData,places,trips:[destination]};
    const before=structuredClone(data);
    const only=worldOverview(data,'2026-12-01');
    assert.deepEqual(only.summary,{countries:1,cities:1,trips:0,days:0,photos:0});
    assert.deepEqual(only.visits,[solo,repeat]);
    const mixed=worldOverview(data,'2026-12-12');
    assert.deepEqual(mixed.summary,{countries:2,cities:2,trips:1,days:3,photos:0});
    assert.equal(mixed.visits.length,4);
    assert.equal(mixed.automatic[0].trip_id,destination.id);
    assert.deepEqual(data,before);
    assert.equal(worldOverview(data,'2027-01-01').summary.cities,3);
});

test('Sorting by region groups country and city aliases in order of latest departure without changing the journal',()=>{
    const trip=(id:string,country:string,city:string,start:string)=>({...destination,id,country,city,start_date:start});
    const trips=[
        trip('old','日本','東京','2024-02-01'),trip('tw','臺灣','台南','2024-08-01'),
        trip('osaka','JP','大阪','2024-06-01'),trip('new','Japan','Tokyo','2025-01-01'),
        trip('other','US','Tokyo','2024-04-01'),
    ];
    const before=structuredClone(trips);
    const list=(order:'date'|'region')=>orderTrips(trips,order).map(t=>t.id);
    assert.deepEqual(list('date'),['new','tw','osaka','other','old']);
    assert.deepEqual(list('region'),['new','old','osaka','tw','other']);
    assert.deepEqual(trips,before);
    assert.deepEqual(orderTrips(trips.filter(t=>t.id!=='new'),'region').map(t=>t.id),['tw','osaka','old','other']);
    const copy={...trips[3],id:'copy',created_at:'2027-01-01'};
    assert.deepEqual(orderTrips([trips[3],copy],'date'),[copy,trips[3]]);
});

test('A city can link to many trips and independent visits without double counting any trip',()=>{
    const old={...destination,id:'old',country:'JP',city:'Tokyo',start_date:'2019-01-01'};
    const future={...destination,id:'later',start_date:'2099-01-01'};
    const side={...destination,id:'side',city:'大阪',start_date:'2021-01-01'};
    const trips=[old,side,destination,future,{...old,id:'other',country:'US'}];
    const pin=visit('日本','東京都',35,139);
    const places=[pin,{...pin,id:'b',trip_id:'side'},{...pin,id:'c',trip_id:'side'},{...pin,id:'d',trip_id:''}];
    const index=tripsByCity(trips,places);
    const group=index.get(cityKey(old))!;
    assert.deepEqual(group.trips.map(t=>t.id),['later','01','side','old']);
    assert.equal(group.independent,1);
    assert.equal(index.get(cityKey(side))?.trips.length,1);
    assert.equal(index.size,3);
    assert.equal(worldOverview({...emptyData,trips,places},'2026-12-20').visits.some(p=>p.trip_id===future.id),false);
});

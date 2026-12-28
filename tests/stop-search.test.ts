import test from 'node:test';
import assert from 'node:assert/strict';
import {footprintIdentity} from '../lib/footprints.ts';
import {localPlaces, photonPlaces, placeRequests, rankPlaces, searchArea} from '../lib/stop-search.ts';

const japan = footprintIdentity('Japan','Tokyo');
const world = footprintIdentity('','');
function match(query:string, area=japan, features:unknown=[]) {
    const scope = searchArea(area,query);
    return rankPlaces(query,scope,localPlaces(query,scope,'zh-Hant'),photonPlaces(features));
}
function feature(name:string,lat:number,lng:number,countrycode='JP',osm_value='') {
    return {properties:{name,countrycode,osm_value},geometry:{coordinates:[lng,lat]}};
}

test('Senso-ji is found offline in all five languages and on an address search',()=>{
    for(const input of ['淺草寺','浅草寺','Sensō-ji','Tokyo Sensoji','東京 淺草寺','金龍山 浅草寺','せんそうじ','센소지','台東区浅草 2-3-1']){
        const hit=match(input)[0];
        assert.equal(hit?.name,'淺草寺',input);
        assert.equal(hit.lat,35.7148);
        assert.equal(hit.lng,139.7967);
    }
    assert.equal(match('淺草')[0].name,'淺草寺');
    assert.equal(match('駅').length,0);
});

test('Temple outranks unrelated businesses, duplicate translations and foreign lookalikes',()=>{
    const hits=match('淺草寺',japan,[
        feature('淺草 rockza',35.71,139.8), feature('淺草里',23,120,'TW'),
        feature('金龍山 浅草寺',35.7134032,139.7955265,'JP','place_of_worship'),
        feature('浅草寺の神木',35.714,139.797,'JP','tree'),
    ]);
    assert.deepEqual(hits.map(h=>h.name),['淺草寺']);
});

test('Trip scope honors translated city names, explicit cities and worldwide searches',()=>{
    const kyoto=searchArea(japan,'京都 清水寺');
    assert.equal(kyoto.center?.[0],'京都');
    const requests=placeRequests('京都 清水寺',kyoto,[]);
    const params=new URL(requests[0]).searchParams;
    assert.equal(params.get('countrycode'),'JP');
    assert.equal(params.get('lat'),String(kyoto.center?.[2]));
    const options=[feature('清水寺',35.42,139.64),feature('清水寺',34.994,135.784)];
    assert.equal(match('京都 清水寺',japan,options)[0].lat,34.994);
    assert.equal(match('清水寺',japan,options)[0].lat,35.42);
    assert.equal(match('Eiffel Tower').length,0);
    assert.equal(match('Tour Eiffel',world)[0].name,'艾菲爾鐵塔');
    assert.equal(match('경복궁',footprintIdentity('韓國','首爾'))[0].name,'景福宮');
    const globalQuery = new URL(placeRequests('hotel',world,[])[0]).searchParams;
    for(const key of ['lat','lon','countrycode']) assert.ok(!globalQuery.has(key));
});

test('Japanese station names and businesses use local spelling and retain the original fallback',()=>{
    for(const [input,spelling] of [['淺草站','浅草駅'],['新宿車站','新宿駅'],['東京鐵塔','東京タワー'],['澀谷拉麵','渋谷ラーメン']]){
        const requests=placeRequests(input,japan,[]).map(url=>new URL(url).searchParams.get('q'));
        assert.deepEqual(requests,[spelling,input]);
    }
    const chain = [feature('一蘭',35.7,139.8),feature('一蘭',35.68,139.68),feature('一蘭',35.68001,139.68),feature('一蘭',25,121,'TW')];
    assert.deepEqual(match('一蘭',japan,chain).map(h=>h.lat),[35.68,35.7]);
    assert.equal(match('一蘭',world,chain).length,3);
});

test('Photon parsing skips invalid pins, handles nameless street addresses and preserves longitude order',()=>{
    const hits=photonPlaces([null,{},feature('broken',99,120),feature('zero',0,0),feature('bad',20,181),
        {properties:{street:'上野通',housenumber:'12',city:'東京'},geometry:{coordinates:[139.78,35.71]}}]);
    assert.equal(hits.length,1);
    assert.equal(hits[0].name,'上野通 12');
    assert.equal(hits[0].address,'上野通 12 · 東京');
    assert.equal(hits[0].lat,35.71);
    assert.equal(hits[0].lng,139.78);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {tripInput,day,daysBetween,travelDays,stats,emptyData,status} from '../lib/model.ts';
import {nearestCity} from '../lib/cities.ts';
import { authPath, safeReturnTo } from '../lib/auth-navigation.ts';
test('Leap day validation',()=>{assert.ok(day.safeParse('2028-02-29').success);assert.ok(!day.safeParse('2026-02-29').success)});
test('Date arithmetic ignores local DST',()=>{assert.equal(daysBetween('2026-03-07','2026-03-09'),2)});
const trip = {id:'trip-1', title:'東京', country:'日本', city:'東京', description:'', created_at:'2026-01-01T00:00:00Z', start_date:'2026-01-01', end_date:'2026-01-03'};
test('Trip status includes departure and return dates',()=>{assert.equal(status(trip,'2026-01-01'),'旅行中');assert.equal(status(trip,'2026-01-03'),'旅行中');assert.equal(status(trip,'2026-01-04'),'回憶收藏')});
test('Travel statistics de-duplicate overlapping days and exclude future days',()=>{assert.equal(travelDays([trip,{...trip,id:'trip-2',start_date:'2026-01-03',end_date:'2026-01-05'}],'2026-01-04'),4)});
test('Future check-ins do not count as visited cities',()=>{assert.equal(stats({...emptyData,places:[{id:'place',trip_id:trip.id,name:'東京站',lat:35.68,lng:139.77,country:'日本',city:'東京',date:'2030-01-01'}]},'2026-01-01').cities,0)});
test('GPS near Tokyo suggests Tokyo',()=>{assert.equal(nearestCity(35.68,139.69)?.city,'東京')});
test('GPS away from supported cities remains unclassified',()=>{assert.equal(nearestCity(0,0),null)});
test('Trips have bounded duration',()=>{assert.ok(!tripInput.safeParse({title:'long',country:'a',city:'b',start_date:'2026-01-01',end_date:'2028-01-01'}).success)});

import type { StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { formatPhotoSource, languages, selectedLanguage, translate } from '../lib/language.ts';
import { messages } from '../lib/messages.ts';
import { localizeBasemap } from '../lib/map-language.ts';

test('Switching between sign-in and sign-up keeps the local destination', () => {
    assert.equal(authPath('login', '/'), '/signin');
    assert.equal(authPath('register', '/'), '/signup');
    const destination = '/settings?tab=profile&filter=1#avatar';
    for (const mode of ['login', 'register'] as const) {
        const url = new URL(authPath(mode, destination), 'https://app.local');
        assert.equal(url.pathname, mode === 'login' ? '/signin' : '/signup');
        assert.equal(safeReturnTo(url.searchParams.get('return_to')), destination);
    }
    for (const value of [undefined, 'https://example.org/', '//example.org/', '/..//example.org/']) {
        assert.equal(safeReturnTo(value), '/');
    }
});

test('Google actions distinguish login and registration in all five languages', () => {
    assert.deepEqual(languages.map(({ id }) => translate(id, 'Google 登入')), [
        'Google 登入', 'Google 登录', 'Sign in with Google', 'Google でログイン', 'Google로 로그인',
    ]);
    assert.deepEqual(languages.map(({ id }) => translate(id, 'Google 註冊')), [
        'Google 註冊', 'Google 注册', 'Sign up with Google', 'Google で新規登録', 'Google로 회원가입',
    ]);
});

test('Language defaults to Traditional Chinese and interpolates without changing input text', () => {
    assert.equal(selectedLanguage(undefined), 'zh-Hant');
    assert.equal(selectedLanguage('invalid'), 'zh-Hant');
    assert.deepEqual(languages.map(({ id }) => translate(id, '設定')), ['設定', '设置', 'Settings', '設定', '설정']);
    assert.equal(translate('zh-Hans', '{image}的頭貼', { image: '臺灣' }), '臺灣的头像');
    assert.equal(translate('en', 'constructor'), 'constructor');
});

test('Every locale retains the placeholders of each source phrase in any word order', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const [key, row] of Object.entries(messages)) {
        assert.equal(row.length, languages.length - 1);
        for (const entry of row) {
            for (const phrase of typeof entry === 'string' ? [entry] : [entry.one, entry.other]) {
                assert.ok(phrase.trim(), key);
                assert.deepEqual(placeholders(phrase), placeholders(key), key);
            }
        }
    }
});

test('Journal prompts and account actions use the vocabulary of the selected locale', () => {
    assert.equal(translate('zh-Hans', '登出'), '退出登录');
    assert.equal(translate('zh-Hans', '每日行程'), '每日行程');
    assert.equal(translate('ja', '有些風景，值得用文字再走一次。'), 'あの日の景色を、言葉でもう一度。');
    assert.equal(translate('ko', '今天，最想留住哪一刻？'), '오늘은 어떤 순간이 마음에 남았나요?');
    assert.equal(translate('en', '世界很大，慢慢收藏。'), 'The world, one trip at a time.');
});

test('Counts and progress follow each language’s own word order', () => {
    for (const [key, single, multiple] of [
        ['{count} 天', 'day', 'days'], ['{count} 張照片', 'photo', 'photos'],
        ['{count} 座城市', 'city', 'cities'], ['{count} 趟旅行', 'trip', 'trips'],
        ['{count} 篇日記', 'entry', 'entries'],
    ]) {
        for (const count of [0, 1, 2]) {
            assert.equal(translate('en', key, { count }), count + ' ' + (count === 1 ? single : multiple));
        }
    }
    assert.equal(translate('en', '· 還有 {count} 天', { count: 1 }), '· 1 day to go');
    assert.equal(translate('ja', '第 {day} 天', { day: 2 }), '2日目');
    assert.equal(translate('ko', '第 {day} 天', { day: 2 }), '2일 차');
    const progress = { done: 3, total: 5 };
    assert.equal(translate('ja', '已完成 {done} / {total} 項', progress), '5件中3件完了');
    assert.equal(translate('ko', '已完成 {done} / {total} 項', progress), '전체 5개 중 3개 완료');
});

test('Names are inserted verbatim and photo metadata is localized only for display', () => {
    const stop = '臺北 · {count} · $&';
    for (const { id } of languages) {
        assert.ok(translate(id, '在地圖上點選「{stop}」的位置。', { stop, count: 2 }).includes(stop));
        assert.equal(translate(id, '在臺灣遇見的第一場雨'), '在臺灣遇見的第一場雨');
    }
    const source = 'EXIF 拍攝日期・GPS 鄰近城市（約 2.3 km）・拍攝日期在旅行範圍外';
    assert.equal(formatPhotoSource('zh-Hant', source), source);
    assert.equal(formatPhotoSource('en', source), 'Date taken (EXIF) · nearby city based on GPS (about 2.3 km away) · taken outside the trip dates');
});

test('Map labels prefer the chosen language and keep road shields and the source style intact', () => {
    const style: StyleSpecification = {
        version: 8, sources: {},
        layers: [
            { id: 'city', type: 'symbol', source: 'base', layout: { 'text-field': ['get', 'name:latin'] } },
            { id: 'shield', type: 'symbol', source: 'base', layout: { 'text-field': '{ref}' } },
        ],
    };
    const expected = ['name:zh-Hant', 'name:zh-Hans', 'name:en', 'name:ja', 'name:ko'];
    languages.forEach(({ id }, index) => {
        const [city, shield] = localizeBasemap(style, id).layers;
        assert.equal(city.type, 'symbol');
        const label = city.layout?.['text-field'];
        assert.ok(Array.isArray(label));
        assert.deepEqual(label[1], ['get', expected[index]]);
        assert.ok(label.some(field => Array.isArray(field) && field[1] === 'name'));
        assert.equal(shield, style.layers[1]);
    });
    assert.deepEqual(style.layers[0], { id: 'city', type: 'symbol', source: 'base', layout: { 'text-field': ['get', 'name:latin'] } });
});

test('Road shield filters skip missing or non-numeric lengths without MapLibre warnings', t => {
    const shield = {
        id: 'shield', type: 'symbol', source: 'base', 'source-layer': 'transportation_name',
        layout: { 'text-field': ['to-string', ['get', 'ref']] },
        filter: ['all', ['<=', ['get', 'ref_length'], 6], ['==', ['get', 'network'], 'us-state']],
    } satisfies SymbolLayerSpecification;
    const unrelated = { ...shield, id: 'other', 'source-layer': 'other' };
    const style: StyleSpecification = { version: 8, sources: {}, layers: [shield, unrelated] };
    const original = structuredClone(style);
    const warnings = t.mock.method(console, 'warn');
    for (const { id } of languages) {
        const [layer, other] = localizeBasemap(style, id).layers;
        assert.equal(layer.type, 'symbol');
        assert.equal(layer.layout, shield.layout);
        assert.equal(other, unrelated);
        const { filter } = featureFilter(layer.filter);
        const matches = (properties: Record<string, unknown>) => filter(
            { zoom: 12 }, { type: 'LineString', properties: { network: 'us-state', ...properties } },
        );
        assert.equal(matches({}), false);
        assert.equal(matches({ ref_length: null }), false);
        assert.equal(matches({ ref_length: '3' }), false);
        assert.equal(matches({ ref_length: 3 }), true);
        assert.equal(matches({ ref_length: 6 }), true);
        assert.equal(matches({ ref_length: 7 }), false);
        assert.equal(matches({ ref_length: 3, network: 'other' }), false);
    }
    assert.equal(warnings.mock.callCount(), 0);
    assert.deepEqual(style, original);
});

import { cities } from './cities.ts';
import type { Place, Trip } from './model.ts';

// Aliases are used only for matching. A traveler's spelling is kept on the record.
const aliases: Record<string, string> = {
    三亞:'Sanya|三亚|三亜|싼야', 廣州:'Guangzhou|广州|廣州市|广州市|広州|광저우',
    雷克雅維克:'Reykjavík|Reykjavik|雷克雅未克|レイキャビク|레이캬비크',
    南極半島:'Antarctic Peninsula|南极半岛|南極半島|남극반도',
    台北:'Taipei|タイペイ|타이베이', 台中:'Taichung|타이중', 高雄:'Kaohsiung|가오슝', 台南:'Tainan|타이난', 花蓮:'Hualien|花莲|화롄',
    東京:'Tokyo|Tōkyō|东京|東京都|とうきょう|도쿄', 大阪:'Osaka|Ōsaka|大阪市|오사카', 京都:'Kyoto|Kyōto|京都市|교토',
    札幌:'Sapporo|札幌市|삿포로', 福岡:'Fukuoka|福冈|福岡市|후쿠오카', 那霸:'Naha|那覇|나하',
    橫濱:'Yokohama|横浜|横滨|横浜市|요코하마', 奈良:'Nara|奈良市|나라', 名古屋:'Nagoya|名古屋市|나고야',
    首爾:'Seoul|首尔|ソウル|서울|서울특별시', 釜山:'Busan|プサン|부산', 上海:'Shanghai|上海市|상하이', 北京:'Beijing|北京市|베이징',
    香港:'Hong Kong|香港特別行政區|홍콩', 澳門:'Macao|Macau|澳门|マカオ|마카오',
    曼谷:'Bangkok|バンコク|방콕', 清邁:'Chiang Mai|清迈|チェンマイ|치앙마이', 新加坡:'Singapore|シンガポール|싱가포르',
    吉隆坡:'Kuala Lumpur|クアラルンプール|쿠알라룸푸르', 河內:'Hanoi|河内|ハノイ|하노이', 胡志明市:'Ho Chi Minh City|ホーチミン|호찌민',
    峇里島:'Bali|巴厘岛|バリ島|발리', 巴黎:'Paris|パリ|파리', 倫敦:'London|伦敦|ロンドン|런던', 羅馬:'Rome|Roma|罗马|ローマ|로마',
    米蘭:'Milan|Milano|米兰|ミラノ|밀라노', 巴塞隆納:'Barcelona|巴塞罗那|バルセロナ|바르셀로나', 馬德里:'Madrid|马德里|マドリード|마드리드',
    阿姆斯特丹:'Amsterdam|アムステルダム|암스테르담', 柏林:'Berlin|ベルリン|베를린', 蘇黎世:'Zurich|Zürich|苏黎世|チューリッヒ|취리히',
    布拉格:'Prague|Praha|プラハ|프라하', 維也納:'Vienna|Wien|维也纳|ウィーン|빈',
    紐約:'NY|New York|New York City|NYC|纽约|ニューヨーク|뉴욕', 洛杉磯:'LA|Los Angeles|洛杉矶|ロサンゼルス|로스앤젤레스',
    舊金山:'SF|San Francisco|旧金山|サンフランシスコ|샌프란시스코', 溫哥華:'Vancouver|温哥华|バンクーバー|밴쿠버', 多倫多:'Toronto|多伦多|トロント|토론토',
    雪梨:'Sydney|悉尼|シドニー|시드니', 墨爾本:'Melbourne|墨尔本|メルボルン|멜버른', 奧克蘭:'Auckland|奥克兰|オークランド|오클랜드',
    杜拜:'Dubai|迪拜|ドバイ|두바이', 伊斯坦堡:'Istanbul|İstanbul|伊斯坦布尔|イスタンブール|이스탄불',
    開羅:'Cairo|开罗|カイロ|카이로', 開普敦:'Cape Town|开普敦|ケープタウン|케이프타운', 里約熱內盧:'Rio de Janeiro|里约热内卢|リオデジャネイロ|리우데자네이루',
};
const countryCodes: Record<string, string> = {
    冰島:'IS',南極洲:'AQ',台灣:'TW',日本:'JP',韓國:'KR',中國:'CN',香港:'HK',澳門:'MO',泰國:'TH',新加坡:'SG',馬來西亞:'MY',越南:'VN',印尼:'ID',
    法國:'FR',英國:'GB',義大利:'IT',西班牙:'ES',荷蘭:'NL',德國:'DE',瑞士:'CH',捷克:'CZ',奧地利:'AT',美國:'US',加拿大:'CA',
    澳洲:'AU',紐西蘭:'NZ',阿拉伯聯合大公國:'AE',土耳其:'TR',埃及:'EG',南非:'ZA',巴西:'BR',
};
const normalize = (s:string) => s.normalize('NFKC').trim().replace(/臺/g,'台').replace(/\s+/g,' ').toLowerCase();
const countries = new Map<string,string>();
const names = new Map<string, (typeof cities)[number]>();
const regions = ['zh-Hant','zh-Hans','en','ja','ko'].map(locale => new Intl.DisplayNames(locale,{type:'region'}));
for (const [name,code] of Object.entries(countryCodes)) {
    for (const label of [name, code, ...regions.map(region=>region.of(code))]) if (label) countries.set(normalize(label),code);
}
for (const [alias,code] of Object.entries({usa:'US',uk:'GB',uae:'AE',korea:'KR',韓国:'KR',香港:'HK',香港特別行政區:'HK',澳門:'MO',澳门:'MO'})) countries.set(alias,code);
// Regional marker only. Do not classify EXIF coordinates as a city in Antarctica.
const peninsula: (typeof cities)[number] = ['南極半島','南極洲',-64.842,-62.533];
for (const point of [...cities,peninsula]) {
    const [city,country] = point;
    for (const name of [city, ...(aliases[city]?.split('|') ?? [])]) names.set(countryCodes[country] + '/' + normalize(name),point);
}

export function footprintIdentity(country:string, city:string) {
    const region = countries.get(normalize(country)) ?? normalize(country);
    const center = names.get(region + '/' + normalize(city));
    return { region, key: JSON.stringify([region, center?.[0] ?? normalize(city)]), center };
}

export type TripOrder = 'date' | 'region';
const newestFirst = (a:Trip,b:Trip) => b.start_date.localeCompare(a.start_date)
    || (b.created_at ?? '').localeCompare(a.created_at ?? '') || a.id.localeCompare(b.id);

export function orderTrips(trips:readonly Trip[], order:TripOrder):Trip[] {
    const sorted = [...trips].sort(newestFirst);
    if (order==='date') return sorted;
    // Insertion order gives each country and city the date of its most recent trip.
    const countries = new Map<string,Map<string,Trip[]>>();
    for (const trip of sorted) {
        const {region,key} = footprintIdentity(trip.country,trip.city);
        let cities = countries.get(region);
        if (!cities) {
            cities=new Map();
            countries.set(region,cities);
        }
        const group = cities.get(key);
        if (group) group.push(trip);
        else cities.set(key,[trip]);
    }
    return [...countries.values()].flatMap(cities=>[...cities.values()].flat());
}

export type CityTrips = {trips:Trip[]; independent:number};
export const cityKey = (item:Pick<Place,'country'|'city'>) => footprintIdentity(item.country,item.city).key;

// A pin is just a coordinate. Include every matching trip, even when a manual pin
// replaced the main city. Planned trips are discoverable without adding map visits.
export function tripsByCity(trips:readonly Trip[],places:readonly Place[]) {
    const groups = new Map<string,CityTrips>();
    const group = (key:string) => {
        let value=groups.get(key);
        if (!value) {
            value={trips:[],independent:0};
            groups.set(key,value);
        }
        return value;
    };
    const keys = new Map<string,Set<string>>();
    for (const trip of trips) {
        keys.set(trip.id,new Set([cityKey(trip)]));
    }
    for (const place of places) {
        const key=cityKey(place);
        if (place.trip_id) keys.get(place.trip_id)?.add(key);
        else group(key).independent++;
    }
    for (const trip of trips) {
        for (const key of keys.get(trip.id)!) group(key).trips.push(trip);
    }
    for (const {trips} of groups.values()) trips.sort(newestFirst);
    return groups;
}

// The label and order follow the latest actual visit.
export function recentCities(visits: Place[]) {
    const latest = new Map<string, Place>();
    for (const visit of visits) {
        const {key} = footprintIdentity(visit.country, visit.city);
        const previous = latest.get(key);
        if (!previous || previous.date < visit.date) latest.set(key, visit);
    }
    return [...latest.values()].sort((a,b) => b.date.localeCompare(a.date));
}

export function footprintLabel({country, city}: Pick<Place, 'country' | 'city'>) {
    return normalize(country) === normalize(city) ? city : country + ' · ' + city;
}

export function validLocation(lat:number, lng:number) {
    // Older versions used (0, 0) for a city that couldn't be located.
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=85 && Math.abs(lng)<=180 && (lat!==0 || lng!==0);
}

export function locatedFootprint(place: Place): Place | null {
    if (validLocation(place.lat, place.lng)) return {...place, name:place.city};
    const {center} = footprintIdentity(place.country,place.city);
    return center ? {...place,name:place.city,lat:center[2],lng:center[3]} : null;
}

export type CityFeature = {
    geometry?: { coordinates?: number[] };
    properties?: { type?:string; name?:string; county?:string; state?:string; country?:string; countrycode?:string };
};

export function cityMatches(features:CityFeature[], region:string) {
    const matches = new Map<string,{label:string;lat:number;lng:number}>();
    for (const {geometry,properties:p} of features) {
        const [lng,lat] = geometry?.coordinates ?? [];
        if (p?.type!=='city' || !p.name || !validLocation(lat,lng)) continue;
        if (/^[A-Z]{2}$/.test(region) && p.countrycode?.toUpperCase()!==region) continue;
        const label = [...new Set([p.name,p.county,p.state,p.country].filter(Boolean))].join(' · ');
        if (!matches.has(label)) matches.set(label,{label,lat,lng});
    }
    return [...matches.values()].slice(0,6);
}

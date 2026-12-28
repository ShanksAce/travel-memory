import { cities as centers, distance } from './cities.ts';
import { footprintIdentity, validLocation } from './footprints.ts';
import { languages, translate, type Language } from './language.ts';
import { tokyoStops } from './tokyo-demo.ts';
import { cities, samples } from './trip-samples.ts';

export type SearchHit = { name:string; address:string; lat:number; lng:number };
type Candidate = SearchHit & { aliases?:string[]; region?:string; kind?:string };
type Area = ReturnType<typeof footprintIdentity>;

const key = (value:string) => value.normalize('NFKC').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC')
    .replace(/臺/g,'台').replace(/淺/g,'浅').replace(/區/g,'区').replace(/車站|车站|駅/g,'站')
    .replace(/[\p{P}\p{Z}\s]/gu,'');

// Reuse the public itineraries and their translations, without creating a trip or reading a user's journal.
let catalog: Candidate[] | undefined;
function landmarks() {
    if (catalog) return catalog;
    const entries:Candidate[] = [];
    for (const id of cities) {
        if (id === 'aq') continue; // Illustrative offshore positions are not searchable landmarks.
        const {city,country,days} = samples[id];
        const {region} = footprintIdentity(country,city);
        const add = (name:string, lat:number, lng:number, address:string) => {
            const aliases = languages.map(({id})=>translate(id,name));
            if (name === '淺草寺') aliases.push('金龍山浅草寺','Sensoji Temple','Asakusa Temple','せんそうじ');
            if (name === '艾菲爾鐵塔') aliases.push('巴黎鐵塔','Tour Eiffel');
            entries.push({name,lat,lng,address,aliases,region});
        };
        if (id === 'tokyo') {
            for (const stop of tokyoStops) add(stop.title,stop.lat!,stop.lng!,stop.address?.startsWith(city) ? stop.address : city+' · '+stop.address);
        } else {
            for (const [,name,lat,lng] of days.flat()) add(name,lat,lng,id==='reyk' ? country : [city,country].join(' · '));
        }
    }
    catalog = entries;
    return entries;
}

// Multi-city trips can name a different city in the same country, e.g. 京都 清水寺.
export function searchArea(trip:Area, query:string):Area {
    if (!/^[A-Z]{2}$/.test(trip.region)) return trip;
    const raw = query.trim().normalize('NFKC');
    const prefix = centers.find(([name])=>raw.startsWith(name) && raw.length>name.length+1)?.[0];
    const requested = footprintIdentity(trip.region,prefix ?? raw.split(/\s+/)[0]);
    return requested.center ? requested : trip;
}

function terms(query:string, {center}:Area) {
    const full = key(query);
    if (!center) return [full];
    const prefixes = [center[0], ...languages.map(({id})=>translate(id,center[0]))].map(key);
    const first = query.trim().split(/\s+/)[0];
    if (footprintIdentity(center[1],first).center===center) prefixes.push(key(first));
    const prefix = prefixes.find(v=>full.startsWith(v) && full.length>=v.length+2);
    return prefix ? [full,full.slice(prefix.length)] : [full];
}

function relevance(hit:Candidate, queries:string[]) {
    const aliases = (hit.aliases ?? [hit.name]).map(key);
    const address = key(hit.address);
    let score = 0;
    for (const [index,q] of queries.entries()) {
        if (q.length<2) continue;
        const match = aliases.includes(q) ? 100 : aliases.some(a=>a.startsWith(q)) ? 67 :
            aliases.some(a=>a.includes(q)) ? 57 : address.includes(q) ? 40 : 0;
        score = Math.max(score,match-index*4);
    }
    return score;
}

export function localPlaces(query:string, area:Area, language:Language): Candidate[] {
    if (query.trim().length<2) return [];
    const queries = terms(query,area);
    return landmarks().filter(hit=>(!/^[A-Z]{2}$/.test(area.region) || hit.region===area.region) && relevance(hit,queries)>0)
        .map(hit=>({...hit,name:translate(language,hit.name)}));
}

// Photon indexes many Japanese businesses under the local spelling.
function japanese(text:string) {
    return text.replace(/(?:東京|东京)[鐵鉄铁]?塔/g,'東京タワー')
        .replace(/淺/g,'浅').replace(/區/g,'区').replace(/东/g,'東').replace(/澀谷|涩谷/g,'渋谷')
        .replace(/(?:車站|车站|站)$/,'駅')
        .replace(/壽司/g,'寿司').replace(/拉麵|拉面/g,'ラーメン').replace(/藥妝/g,'ドラッグストア')
        .replace(/飯店|酒店/g,'ホテル').replace(/廣/g,'広').replace(/樂/g,'楽');
}

export function placeRequests(input:string, area:Area, local:Candidate[]) {
    const raw = input.trim().normalize('NFKC');
    const queries = terms(raw,area);
    const exact = local.find(hit=>relevance(hit,queries)>=96);
    const locale = {CN:'zh-Hans',KR:'ko',JP:'ja',TW:'zh-Hant',HK:'zh-Hant'} as const;
    const language = Object.hasOwn(locale,area.region) ? locale[area.region as keyof typeof locale] : 'en';
    const title = exact?.aliases?.[0];
    // Photon lists the temple under its full name 金龍山 浅草寺. Its romanization finds the temple itself.
    const translated = title==='淺草寺' ? 'Senso-ji' : title && translate(language,title);
    const preferred = area.region==='JP' ? japanese(raw) : raw;
    const first = translated || preferred;
    const city = area.center?.[0];
    const split = city && raw.startsWith(city) && raw.length>city.length+1
        ? city+' '+raw.slice(city.length).trimStart() : raw;
    const alternate = first!==preferred ? preferred : first!==raw ? raw : split;
    return [...new Set([first,alternate])].map(q=>{
        const params = new URLSearchParams({q,limit:'20'});
        if (/^[A-Z]{2}$/.test(area.region)) params.set('countrycode',area.region);
        if (area.center) {
            params.set('lat',String(area.center[2]));
            params.set('lon',String(area.center[3]));
        }
        return 'https://photon.komoot.io/api/?'+params;
    });
}

type Feature = {properties?:Record<string,unknown>;geometry?:{coordinates?:unknown}};
export function photonPlaces(features:unknown): Candidate[] {
    if (!Array.isArray(features)) return [];
    return features.flatMap((feature:Feature)=>{
        const coords = feature?.geometry?.coordinates;
        const p = feature?.properties;
        if (!p || !Array.isArray(coords)) return [];
        const [lng,lat] = coords;
        if (!validLocation(lat,lng)) return [];
        const text = (field:string) => typeof p[field]==='string' ? p[field].trim() : '';
        const street = [text('street'),text('housenumber')].filter(Boolean).join(' ');
        const name = text('name') || street || text('city');
        const address = [...new Set([street,text('district'),text('city')||text('town'),text('state'),text('country')].filter(Boolean))].join(' · ');
        return name ? [{name,address,lat,lng,kind:text('osm_value'),region:text('countrycode').toUpperCase()}] : [];
    });
}

export function rankPlaces(input:string, area:Area, local:Candidate[], online:Candidate[]) {
    const queries = terms(input,area);
    if (area.region==='JP') queries.push(key(japanese(input)));
    const ranked = [...local,...online].flatMap(hit=>{
        if (/^[A-Z]{2}$/.test(area.region) && hit.region && hit.region!==area.region) return [];
        const match = relevance(hit,queries);
        if (hit.aliases && !match) return [];
        const km = area.center ? distance(hit.lat,hit.lng,area.center[2],area.center[3]) : 0;
        const penalty = ['bus_stop','traffic_signals','board','guidepost','tree','bicycle_rental','map','construction'].includes(hit.kind ?? '') ? 14 : 0;
        const score = match + (hit.aliases ? 5 : 0) - penalty - Math.min(32,km/3);
        return [{hit,score,match,penalty}];
    }).sort((a,b)=>b.score-a.score);
    const results:Candidate[] = [];
    const strong = ranked.some(r=>r.match>=90);
    for (const {hit,match,penalty} of ranked) {
        if (strong && (!match || (match<90 && penalty))) continue;
        if (results.some(other=>{
            const km = distance(hit.lat,hit.lng,other.lat,other.lng);
            const sameName = [other.name,...other.aliases ?? []].some(v=>key(v)===key(hit.name));
            return km===0 || (sameName && km<(other.aliases ? 0.3 : 0.08));
        })) continue;
        results.push(hit);
        if (results.length===8) break;
    }
    return results;
}

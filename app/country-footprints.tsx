'use client';

import { useLanguage } from './language-provider';
import { useState } from 'react';
import type { Data } from '../lib/model';
import { footprintIdentity } from '../lib/footprints';

export default function CountryFootprints({data, today, openTrip}: {
    data:Data; today:string; openTrip:(id:string, tab?:'photos'|'diaries')=>void;
}) {
    const { language, t } = useLanguage();
    const [selected,setSelected]=useState('');
    const groups=new Map<string,typeof data.places>();
    for (const place of data.places) {
        if (place.date>today) continue;
        const country=footprintIdentity(place.country,place.city).region;
        const places=groups.get(country) || [];
        places.push(place);groups.set(country,places);
    }
    if (!groups.size) return null;
    const countryName=(key:string)=>groups.get(key)![0].country;
    const countries=[...groups.keys()].sort((a,b)=>countryName(a).localeCompare(countryName(b),language));
    const active=groups.has(selected)?selected:countries[0];
    const records=groups.get(active)!;
    const visits=new Set(records.map(place=>place.trip_id));
    const cities=[...new Map(records.map(place=>[footprintIdentity(place.country,place.city).key,place.city])).values()];
    return <section className="content-frame country-footprints" aria-labelledby="country-title">
        <div className="country-heading"><h2 id="country-title">{t("走過的國家與地區")}</h2><label className="field">{t("選擇國家或地區")} <select value={active} onChange={event=>setSelected(event.target.value)}>
                {countries.map(country=><option key={country} value={country}>{countryName(country)}</option>)}
            </select></label></div>
        <p>{t("{count} 趟旅行", {count: visits.size})} · {t("{count} 座城市", {count: cities.length})} · {cities.join(language === 'en' || language === 'ko' ? ', ' : '、')}</p>
        {data.trips.filter(trip=>visits.has(trip.id)).map(trip=><div className="country-trip" key={trip.id}>
            <button className="text-button" onClick={()=>openTrip(trip.id)}>{trip.title}</button>
            <time dateTime={trip.start_date}>{trip.start_date}</time>
            <button className="text-button" onClick={()=>openTrip(trip.id,'photos')}>{t("{count} 張照片", {count: data.photos.filter(p=>p.trip_id===trip.id).length})}</button>
            <button className="text-button" onClick={()=>openTrip(trip.id,'diaries')}>{t("{count} 篇日記", {count: data.diaries.filter(d=>d.trip_id===trip.id).length})}</button>
        </div>)}
    </section>;
}

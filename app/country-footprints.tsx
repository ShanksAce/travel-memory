'use client';

import { useLanguage } from './language-provider';
import { useState } from 'react';
import type { Data } from '../lib/model';
import { footprintIdentity } from '../lib/footprints';

export default function CountryFootprints({data, places, openTrip, manage}: {
    manage:(country:string)=>void;
    data:Data; places:Data['places']; openTrip:(id:string, tab?:'photos'|'diaries')=>void;
}) {
    const { language, t } = useLanguage();
    const [selected,setSelected]=useState('');
    const groups=new Map<string,typeof data.places>();
    for (const place of places) {
        const country=footprintIdentity(place.country,place.city).region;
        const group=groups.get(country) || [];
        group.push(place);groups.set(country,group);
    }
    if (!groups.size) return null;
    const countryName=(key:string)=>groups.get(key)![0].country;
    const countries=[...groups.keys()].sort((a,b)=>countryName(a).localeCompare(countryName(b),language));
    const active=groups.has(selected)?selected:countries[0];
    const records=groups.get(active)!;
    const visits=new Set(records.map(place=>place.trip_id).filter(Boolean));
    const standalone=records.filter(place=>!place.trip_id);
    const cities=[...new Map(records.map(place=>[footprintIdentity(place.country,place.city).key,place.city])).values()];
    const separator=language === 'en' || language === 'ko' ? ', ' : '、';
    const counts=(items:{trip_id:string}[])=>{
        const map=new Map<string,number>();
        for(const item of items) map.set(item.trip_id,(map.get(item.trip_id) ?? 0)+1);
        return map;
    };
    const photos=counts(data.photos), diaries=counts(data.diaries);
    return <section className="content-frame country-footprints" aria-labelledby="country-title">
        <div className="country-heading"><h2 id="country-title">{t("走過的國家與地區")}</h2><label className="field">{t("選擇國家或地區")} <select value={active} onChange={event=>setSelected(event.target.value)}>
                {countries.map(country=><option key={country} value={country}>{countryName(country)}</option>)}
            </select></label></div>
        <p>{visits.size>0 && <>{t("{count} 趟旅行", {count: visits.size})} · </>}{t("{count} 座城市", {count: cities.length})} · {cities.slice(0,3).join(separator)}</p>
        {cities.length>3 && <details key={active}>
            <summary>{t('＋另外 {count} 個城市',{count:cities.length-3})}</summary>
            <p>{cities.slice(3).join(separator)}</p>
        </details>}
        {standalone.length>0 && <button className="text-button" onClick={()=>manage(countryName(active))}>
            {t('{count} 筆獨立足跡',{count:standalone.length})}
        </button>}
        <div className="country-trips" key={'trips-'+active}>
            {data.trips.filter(trip=>visits.has(trip.id)).map(trip=><div className="country-trip" key={trip.id}>
                <button className="text-button" onClick={()=>openTrip(trip.id)}>{trip.title}</button>
                <time dateTime={trip.start_date}>{trip.start_date}</time>
                <button className="text-button" onClick={()=>openTrip(trip.id,'photos')}>{t("{count} 張照片", {count: photos.get(trip.id) ?? 0})}</button>
                <button className="text-button" onClick={()=>openTrip(trip.id,'diaries')}>{t("{count} 篇日記", {count: diaries.get(trip.id) ?? 0})}</button>
            </div>)}
        </div>
    </section>;
}

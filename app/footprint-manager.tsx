'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Data, Place, Trip } from '../lib/model';
import { footprintLabel, footprintIdentity, locatedFootprint } from '../lib/footprints';
import { useLanguage } from './language-provider';
import styles from './footprint-manager.module.css';

type Props = {
    data: Data;
    automatic: Place[];
    initialQuery: string;
    initialCityKey?: string;
    initialSolo: boolean;
    today: string;
    backLabel: string;
    back: () => void;
    add: (trip?: Trip) => void;
    edit: (place: Place) => void;
    remove: (place: Place) => void;
    editTrip: (trip: Trip) => void;
    openTrip: (id: string) => void;
};

const normalize = (text:string) => text.normalize('NFKC').toLowerCase().replaceAll('臺','台').trim();
const pageSize = 40;

export default function FootprintManager({data, automatic, initialQuery, initialCityKey, initialSolo, today, backLabel, back, add, edit, remove, editTrip, openTrip}: Props) {
    const {t} = useLanguage();
    const [query,setQuery] = useState(initialQuery);
    const [exactCity,setExactCity] = useState(initialCityKey);
    const [scope,setScope] = useState(initialSolo?'solo':'all');
    const [limit,setLimit] = useState(pageSize);
    const trips = useMemo(()=>new Map(data.trips.map(trip=>[trip.id,trip])),[data.trips]);
    // Show all saved visits, including future ones that do not count towards the map yet.
    const visits = useMemo(()=>[
        ...data.places.map(place=>({place,derived:false})),
        ...automatic.map(place=>({place,derived:true})),
    ].sort((a,b)=>b.place.date.localeCompare(a.place.date)),[data.places,automatic]);
    const term = normalize(query);
    const region = footprintIdentity(query,'').region;
    const filtered = visits.filter(({place})=>{
        if (scope==='solo' && place.trip_id || scope==='linked' && !place.trip_id) return false;
        if (!term) return true;
        const identity = footprintIdentity(place.country,place.city);
        if (exactCity) return identity.key===exactCity;
        return region===identity.region || footprintIdentity(place.country,query).key===identity.key
            || normalize([place.country,place.city,place.name,place.date,trips.get(place.trip_id)?.title].join(' ')).includes(term);
    });
    return <section className={styles.manager} aria-labelledby="visits-title">
        <button className="text-button" onClick={back}><ArrowLeft size={16}/>{backLabel}</button>
        <div className={styles.heading}>
            <h1 id="visits-title">{t('旅行足跡')}</h1>
            <button className="button primary" onClick={()=>add()}><Plus size={16}/>{t('新增足跡')}</button>
        </div>
        {visits.length>0 && <div className={styles.filters}>
            <label className="field">
                <input type="search" aria-label={t('搜尋國家、城市或旅行')} placeholder={t('搜尋國家、城市或旅行')}
                    value={query} onChange={event=>{setExactCity(undefined);setQuery(event.target.value);setLimit(pageSize);}}/>
            </label>
            <label className="field">
                <select value={scope} aria-label={t('足跡篩選')} onChange={event=>{setScope(event.target.value);setLimit(pageSize);}}>
                    <option value="all">{t('全部足跡')}</option>
                    <option value="solo">{t('獨立足跡')}</option>
                    <option value="linked">{t('已連結旅行')}</option>
                </select>
            </label>
        </div>}
        {!filtered.length && <p className={styles.empty}>{visits.length ? t('沒有符合的足跡。') : t('從去過的第一座城市開始。')}</p>}
        <ul className={styles.list}>
            {filtered.slice(0,limit).map(({place,derived})=>{
                const trip=trips.get(place.trip_id);
                const label=footprintLabel(place);
                const located=locatedFootprint(place);
                return <li key={JSON.stringify([derived,place.trip_id,place.id])}>
                    <MapPin size={19} aria-hidden/>
                    <div className={styles.entry}>
                        <h2>{label}</h2>
                        {place.name && place.name!==place.city && <span>{place.name}</span>}
                        <div className={styles.meta}>
                            <time dateTime={place.date}>{place.date}</time>
                            {trip ? <button className="text-button" onClick={()=>openTrip(trip.id)}>{trip.title}</button> : <span>{t('獨立足跡')}</span>}
                            {derived && <span className="pill">{t('主要城市')}</span>}
                            {place.date>today && <span className="pill">{t('尚未到訪')}</span>}
                            {!located && <button className="text-button" onClick={()=>derived ? add(trip) : edit(place)}>{t('待定位')} · {t('在地圖上定位')}</button>}
                        </div>
                    </div>
                    {derived && trip ? <button className={'text-button '+styles.change} onClick={()=>editTrip(trip)}>{t('編輯旅行')}</button> :
                        <div className={styles.actions}>
                            <button className="icon-button" aria-label={t('編輯足跡')+' · '+label} onClick={()=>edit(place)}><Pencil size={16}/></button>
                            <button className="icon-button" aria-label={t('刪除足跡')+' · '+label} onClick={()=>remove(place)}><Trash2 size={16}/></button>
                        </div>}
                </li>;
            })}
        </ul>
        {limit<filtered.length && <button className="button" onClick={()=>setLimit(n=>n+pageSize)}>{t('顯示更多足跡')}</button>}
    </section>;
}

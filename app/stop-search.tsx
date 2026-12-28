'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { footprintIdentity } from '../lib/footprints';
import { localPlaces, photonPlaces, placeRequests, rankPlaces, searchArea, type SearchHit } from '../lib/stop-search';
import { useLanguage } from './language-provider';

export default function StopSearch({ country='', city='', lat, lng, address }: {
    country?: string; city?: string; lat?: number | null; lng?: number | null; address?: string;
}) {
    const { t, language } = useLanguage();
    const [query,setQuery] = useState('');
    const [global,setGlobal] = useState(false);
    const [online,setOnline] = useState<ReturnType<typeof photonPlaces>>([]);
    const [selected,setSelected] = useState<SearchHit|null>(null);
    const [busy,setBusy] = useState(false);
    const [message,setMessage] = useState('');
    const current = useRef<AbortController|null>(null);
    useEffect(()=>()=>current.current?.abort(),[]);

    const trip = useMemo(()=>footprintIdentity(country,city),[country,city]);
    const area = useMemo(()=>global ? footprintIdentity('','') : searchArea(trip,query),[global,trip,query]);
    const local = useMemo(()=>localPlaces(query,area,language),[query,area,language]);
    const results = useMemo(()=>rankPlaces(query,area,local,online),[query,area,local,online]);

    function reset() {
        current.current?.abort();
        current.current = null;
        setBusy(false);
        setMessage('');
        setOnline([]);
    }
    async function search() {
        if (busy || query.trim().length<2) return;
        const request = new AbortController();
        current.current = request;
        setBusy(true);
        setMessage('');
        const timeout = setTimeout(()=>request.abort(),8000);
        try {
            for (const url of placeRequests(query,area,local)) {
                const response = await fetch(url,{signal:request.signal});
                if (!response.ok) throw Error();
                const body = await response.json() as {features?:unknown};
                if (current.current!==request) return;
                const hits = photonPlaces(body.features ?? []);
                if (hits.length) {
                    setOnline(hits);
                    return;
                }
            }
            setOnline([]);
            if (!local.length) setMessage(t('找不到地點，試試當地語言店名、完整地址，或到地圖上選點。'));
        } catch {
            if (current.current===request && !local.length)
                setMessage(t('地點搜尋暫時無法使用，仍可在地圖上選點。'));
        } finally {
            clearTimeout(timeout);
            if (current.current===request) setBusy(false);
        }
    }
    return <div className="stop-search">
        <label className="field">{t('搜尋店家、景點或地址')}
            <input type="search" autoComplete="off" value={query} maxLength={150}
                onChange={e=>{reset();setQuery(e.target.value);}}
                onKeyDown={e=>{
                    if (e.key==='Enter' && !e.nativeEvent.isComposing && e.keyCode!==229) {
                        e.preventDefault();
                        void search();
                    }
                }} placeholder={t('例如：清水寺、咖啡店名')}/>
        </label>
        <div className="stop-search-actions field">
            {/^[A-Z]{2}$/.test(trip.region) && <select aria-label={t('搜尋範圍')} value={global?'all':'trip'}
                onChange={e=>{reset();setGlobal(e.target.value==='all');}}>
                <option value="trip">{country}</option>
                <option value="all">{t('全球')}</option>
            </select>}
            <button className="button" type="button" onClick={()=>void search()} disabled={busy || query.trim().length<2}>
                {busy?t('搜尋中…'):t('搜尋地點')}
            </button>
        </div>
        {message && <div className="helper" role="status">{message}</div>}
        {results.length>0 && <ul>{results.map(p=><li key={p.lat+','+p.lng}>
            <button type="button" onClick={e=>{
                reset();
                setSelected(p);
                setQuery('');
                const title=e.currentTarget.form?.elements.namedItem('title');
                if (title instanceof HTMLInputElement) title.value=p.name.slice(0,160);
            }}>
                <MapPin size={16} aria-hidden="true"/>
                <span><strong>{p.name}</strong>{p.address && <small>{p.address}</small>}</span>
            </button>
        </li>)}</ul>}
        <input type="hidden" name="lat" value={selected?.lat ?? lat ?? ''}/>
        <input type="hidden" name="lng" value={selected?.lng ?? lng ?? ''}/>
        <input type="hidden" name="address" value={(selected?.address ?? address ?? '').slice(0,500)}/>
        {(selected || lat!=null && lng!=null) && <p className="helper">{t('已定位')}{(selected?.address ?? address) ? '：'+(selected?.address ?? address) : ''}</p>}
        <small className="helper">{t('地點資料：')}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t('© OpenStreetMap 貢獻者')}</a></small>
    </div>;
}

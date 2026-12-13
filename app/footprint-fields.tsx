'use client';

import { useRef, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { cityMatches, footprintIdentity, validLocation, type CityFeature } from '../lib/footprints';
import type { Place, Trip } from '../lib/model';
import WorldMap from './world-map';
import { useLanguage } from './language-provider';

type Point = { lat:number; lng:number };
type Hit = Point & { label:string };

export default function FootprintFields({ record, trip }: { record?:Place; trip?:Trip }) {
    const { t } = useLanguage();
    const [country,setCountry] = useState(record?.country ?? trip?.country ?? '');
    const [city,setCity] = useState(record?.city ?? trip?.city ?? '');
    const [pin,setPin] = useState<Point|null>(record && validLocation(record.lat,record.lng) ? record : null);
    const [open,setOpen] = useState(false);
    const [hits,setHits] = useState<Hit[]>([]);
    const [busy,setBusy] = useState(false);
    const [notice,setNotice] = useState('');
    const request = useRef(0);
    const { center, region } = footprintIdentity(country,city);
    const point = pin ?? (center ? {lat:center[2],lng:center[3]} : null);
    const marker = point && { id:'pin', trip_id:'', date:'', name:city, country, city, lat:point.lat, lng:point.lng };

    function changePin(value:Point|null) {
        request.current++;
        setPin(value);
        setBusy(false);
        setHits([]);
        setNotice('');
    }
    async function search() {
        const id = ++request.current;
        setBusy(true);
        setHits([]);
        setNotice('');
        try {
            // A country suffix can turn a city into a station search. Match known countries by ISO code locally.
            const q = /^[A-Z]{2}$/.test(region) ? city.trim() : city.trim() + ' ' + country.trim();
            const query = new URLSearchParams({q,layer:'city',limit:'12'});
            const response = await fetch('https://photon.komoot.io/api/?' + query, {signal:AbortSignal.timeout(8000)});
            if (!response.ok) throw Error();
            const body = await response.json() as { features?:CityFeature[] };
            if (id !== request.current) return;
            const matches = cityMatches(body.features ?? [], region);
            setHits(matches);
            if (!matches.length) setNotice('找不到城市，請在地圖上點選位置。');
        } catch {
            if (id === request.current) setNotice('地點搜尋暫時無法使用，仍可在地圖上選點。');
        } finally {
            if (id === request.current) setBusy(false);
        }
    }
    return <>
        <div className="field-pair">
            <label className="field">{t('國家／地區')}<input name="country" list="countries" value={country} required maxLength={160}
                onChange={e=>{setCountry(e.target.value);changePin(null);}}/></label>
            <label className="field">{t('城市')}<input name="city" list="cities" value={city} required maxLength={160}
                onChange={e=>{setCity(e.target.value);changePin(null);}}/></label>
        </div>
        <input type="hidden" name="lat" value={point?.lat ?? 0}/>
        <input type="hidden" name="lng" value={point?.lng ?? 0}/>
        <div className="footprint-location">
            <div className="footprint-status">
                <MapPin size={16} aria-hidden/>
                <span role="status">{point ? t('已定位') : t('待定位')}</span>
                <button type="button" className="text-button" aria-expanded={open} onClick={()=>setOpen(!open)}>
                    {open ? t('收起地圖') : t('在地圖上定位')}
                </button>
            </div>
            {!point && <p className="helper">{t('可以先儲存，補上位置後就會顯示在地圖上。')}</p>}
            {open && <div className="stop-search">
                <p className="helper">{t('點選地圖，或將城市與國家名稱送至 Photon 搜尋。')}</p>
                <button type="button" className="button" disabled={busy || !city.trim() || !country.trim()} onClick={search}>
                    <Search size={15}/>{busy ? t('搜尋中…') : t('搜尋城市')}
                </button>
                {notice && <p role="status" className="helper">{t(notice)}</p>}
                {hits.length>0 && <ul>{hits.map(hit=><li key={hit.label+hit.lat+','+hit.lng}>
                    <button type="button" className="button" onClick={()=>changePin(hit)}>{hit.label}</button>
                </li>)}</ul>}
                <WorldMap places={marker ? [marker] : []} fit onPick={(lat,lng)=>{if (validLocation(lat,lng)) changePin({lat,lng});}}/>
            </div>}
        </div>
    </>;
}

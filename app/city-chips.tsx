'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, MapPin, X } from 'lucide-react';
import { cityKey, type CityTrips, footprintIdentity, footprintLabel, locatedFootprint, recentCities } from '../lib/footprints';
import type { Place } from '../lib/model';
import { useLanguage } from './language-provider';
import styles from './city-chips.module.css';

const normalize = (s:string) => s.normalize('NFKC').toLowerCase().replaceAll('臺','台').trim();

type TripGroups = ReadonlyMap<string,CityTrips>;

function TripCount({count}: {count:number}) {
    const {t}=useLanguage();
    return count>1 ? <small className={styles.count}>{t('{count} 趟旅行',{count})}</small> : null;
}

export function CityTripPicker({city,group,today,openTrip,independent,close}: {
    city:Place; group:CityTrips; today:string;
    openTrip:(id:string)=>void; independent:()=>void; close:()=>void;
}) {
    const {t}=useLanguage();
    const dialog=useRef<HTMLDialogElement>(null);
    useLayoutEffect(()=>{dialog.current?.showModal();},[]);
    const {trips}=group;
    return <dialog ref={dialog} className={styles.dialog+' '+styles.picker} aria-labelledby="city-trips-title" onClose={close}>
        <header>
            <div>
                <h2 id="city-trips-title">{footprintLabel(city)}</h2>
                <p>{t('選擇旅行')}</p>
            </div>
            <button type="button" className="icon-button" aria-label={t('關閉')} onClick={()=>dialog.current?.close()}><X size={18}/></button>
        </header>
        <div className={styles.results}>
            {trips.map(trip=><button type="button" key={trip.id} data-trip-id={trip.id} onClick={()=>openTrip(trip.id)}>
                <span>
                    <strong>{trip.title}</strong>
                    <span className={styles.dates}>
                        <time dateTime={trip.start_date}>{trip.start_date}</time>
                        <span>—</span>
                        <time dateTime={trip.end_date}>{trip.end_date}</time>
                    </span>
                    {trip.start_date>today && <small>{t('即將出發')}</small>}
                </span>
                <ChevronRight size={18} aria-hidden/>
            </button>)}
            {group.independent>0 && <button type="button" data-independent onClick={independent}>
                <span>{t('{count} 筆獨立足跡',{count:group.independent})}</span>
                <ChevronRight size={18} aria-hidden/>
            </button>}
        </div>
    </dialog>;
}

function CityList({cities, tripGroups, openVisit, close}: {
    tripGroups:TripGroups;
    cities: Place[]; openVisit: (place:Place)=>void; close:()=>void;
}) {
    const { t } = useLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const [query,setQuery] = useState('');
    useLayoutEffect(() => { dialog.current?.showModal(); }, []);
    const groups = new Map<string,Place[]>();
    const term = normalize(query);
    for (const city of cities) {
        const {region,key} = footprintIdentity(city.country, city.city);
        if (term && !normalize(city.country + ' ' + city.city).includes(term) &&
            !normalize(t(city.city)).includes(term) &&
            footprintIdentity(city.country,query).key !== key) continue;
        const group = groups.get(region) ?? [];
        group.push(city);
        groups.set(region,group);
    }
    return <dialog ref={dialog} className={styles.dialog} aria-labelledby="cities-title" onClose={close}>
        <header>
            <h2 id="cities-title">{t('到訪城市')} · {cities.length}</h2>
            <button className="icon-button" aria-label={t('關閉')} onClick={()=>dialog.current?.close()}><X size={18}/></button>
        </header>
        <input type="search" aria-label={t('搜尋城市')} placeholder={t('搜尋城市')} value={query}
            onChange={e=>setQuery(e.target.value)}/>
        <div className={styles.results} key={term}>
            {!groups.size && <p role="status">{t('沒有符合的城市')}</p>}
            {[...groups].map(([region,places])=><section key={region}>
                <h3>{places[0].country}</h3>
                {places.map(p=><button key={p.id} onClick={()=>{dialog.current?.close();openVisit(p);}}>
                    <span>{p.city} <TripCount count={tripGroups.get(cityKey(p))?.trips.length ?? 0}/></span><time>{p.date}</time>
                </button>)}
            </section>)}
        </div>
    </dialog>;
}

export default function CityChips({visits,tripGroups,openVisit}: {visits:Place[];tripGroups:TripGroups;openVisit:(place:Place)=>void}) {
    const {t} = useLanguage();
    const [open,setOpen] = useState(false);
    const row = useRef<HTMLDivElement>(null);
    const more = useRef<HTMLButtonElement>(null);
    const cities = useMemo(()=>recentCities(visits),[visits]);

    // Measure real localized pills, including the overflow control. Only a bounded
    // prefix can fit in two rows at the maximum page width.
    useLayoutEffect(()=>{
        const root=row.current!, trigger=more.current!;
        const chips=Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-city]'));
        const fit=()=>{
            if(!root.clientWidth || !chips.length) return;
            trigger.hidden=true;
            for (const chip of chips) chip.hidden=false;
            const thirdRow=(el:HTMLElement)=>el.offsetTop >= chips[0].offsetTop + 2 * chips[0].offsetHeight;
            let n=chips.findIndex(thirdRow);
            if(n<0) n=chips.length;
            if(n===cities.length) return;
            for(let i=n;i<chips.length;i++) chips[i].hidden=true;
            trigger.hidden=false;
            while(true) {
                trigger.textContent=t('＋另外 {count} 個城市',{count:cities.length-n});
                if(n<=1 || !thirdRow(trigger)) break;
                chips[--n].hidden=true;
            }
        };
        fit();
        // Hiding pills changes the row height. Only respond to width changes
        // and keep layout writes outside ResizeObserver's delivery cycle.
        let width=root.clientWidth;
        let frame=0;
        const queueFit=()=>{
            cancelAnimationFrame(frame);
            frame=requestAnimationFrame(fit);
        };
        const observer=new ResizeObserver(()=>{
            if (root.clientWidth===width) return;
            width=root.clientWidth;
            queueFit();
        });
        observer.observe(root);
        document.fonts.addEventListener('loadingdone',queueFit);
        return ()=>{
            observer.disconnect();
            cancelAnimationFrame(frame);
            document.fonts.removeEventListener('loadingdone',queueFit);
        };
    },[cities,tripGroups,t]);
    return <>
        <div ref={row} className={'place-chips '+styles.chips} aria-label={t('到訪足跡')}>
            {cities.slice(0,48).map(p=>{
                const label=footprintLabel(p)+(locatedFootprint(p)?'':' · '+t('待定位'));
                return <button key={p.id} data-city title={label} onClick={()=>openVisit(p)}>
                    <MapPin size={14} aria-hidden="true"/><span>{label}</span>
                    <TripCount count={tripGroups.get(cityKey(p))?.trips.length ?? 0}/>
                </button>;
            })}
            <button ref={more} hidden aria-haspopup="dialog" onClick={()=>setOpen(true)}/>
        </div>
        {open && <CityList cities={cities} tripGroups={tripGroups} openVisit={openVisit} close={()=>setOpen(false)}/>}
    </>;
}

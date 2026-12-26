'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { offsetDay } from '../lib/tokyo-demo';
import { cities, samples, sampleCopy, sampleStart, type City } from '../lib/trip-samples';
import { sampleImages } from '../lib/sample-images';
import { today } from '../lib/model';
import { useLanguage } from './language-provider';
import WorldMap from './world-map';
import styles from './tokyo-preview.module.css';

function preview(city:City) {
const {trip:tokyoTrip,stops}=sampleCopy({city,start:'2027-01-01',copyId:'00000000-0000-4000-8000-000000000001'},'preview');
const days = [0,1,2].map(index => stops.filter(s=>s.date===offsetDay(tokyoTrip.start_date,index)));
const routes = days.map(stops=>stops.map(s=>({
    id:s.id, trip_id:s.trip_id, date:s.date, city:tokyoTrip.city, country:tokyoTrip.country,
    name:s.title, lat:s.lat!, lng:s.lng!,
})));

return {days,routes,stops};
}
const previews=cities.map(preview);

export default function TokyoPreview({ onClose, onSave, seoulPresentation }: {
    seoulPresentation: boolean;
    onClose:()=>void;
    onSave:(data:{city:City;start:string; copyId:string})=>Promise<void>;
}) {
    const {t} = useLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const token = useRef('');
    const [day,setDay] = useState(0);
    const [focus,setFocus] = useState('');
    const [city,setCity]=useState<City>(seoulPresentation ? 'seoul' : 'tokyo');
    const sample=samples[city];
    const {days,routes,stops}=previews[cities.indexOf(city)];
    const [start,setStart] = useState(()=>sampleStart(city, today(), seoulPresentation));
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState('');
    useEffect(()=>{dialog.current?.showModal();},[]);
    const points = routes[day];
    return <dialog ref={dialog} className={styles.preview} aria-labelledby="tokyo-title"
        onCancel={e=>{e.preventDefault(); if (!busy) onClose();}}>
        <header className={styles.header}>
            <div>
                <h2 id="tokyo-title">{t(sample.title)} · {t('{count} 站',{count:stops.length})}</h2>
                <p className="helper">{t('範本預覽不會加入你的旅行或足跡。')}</p>
            </div>
            <button className="icon-button" aria-label={t('關閉')} onClick={onClose} disabled={busy}><X size={20}/></button>
        </header>
        <div className={styles.cities}>
            {cities.map(key=><button key={key} disabled={busy} aria-pressed={key===city} onClick={()=>{
                setCity(key);setDay(0);setFocus('');setError('');token.current='';setStart(sampleStart(key, today(), seoulPresentation));
            }}>{t(samples[key].city)}</button>)}
        </div>
        <div className={styles.content}>
            <div className={styles.map}>
                <WorldMap fit places={points} route={points} numbers={Object.fromEntries(points.map((p,i)=>[p.id,i+1]))}
                    focus={points.find(p=>p.id===focus)} onSelectPlace={p=>setFocus(p.id)}/>
            </div>
            <section className={styles.schedule}>
                <div className={styles.days}>
                    {days.map((_,i)=><button key={i} aria-pressed={i===day} onClick={()=>{setDay(i);setFocus('');}}>
                        {t('第 {day} 天',{day:i+1})}
                    </button>)}
                </div>
                {days[day].map((stop,i)=><button className={styles.stop} key={stop.id} aria-pressed={focus===stop.id} onClick={()=>setFocus(focus===stop.id?'':stop.id)}>
                    <span>{i+1}</span>
                    <time>{stop.time}</time>
                    <strong>{t(stop.title)}</strong>
                </button>)}
                <div className={styles.pictures}>{sample.pictures.filter(([index])=>days[day].includes(stops[index])).map(([index,key])=>{
                    const img=sampleImages[key];
                    return <figure key={key}>
                        <a href={img.url} target="_blank" rel="noreferrer" aria-label={t(stops[index].title)} style={{backgroundImage:'url('+img.path+')'}}/>
                        <figcaption>{img.author} · <a href={img.link} target="_blank" rel="noreferrer">{img.license}</a></figcaption>
                    </figure>;
                })}</div>
                {sample.entries.filter(([i])=>days[day].includes(stops[i])).map(([i,title,body])=>
                    <details key={i}><summary>{title}</summary><p className="helper">{body}</p></details>)}
            </section>
        </div>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <form className={styles.save} onSubmit={async event=>{
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            token.current ||= crypto.randomUUID();
            try { await onSave({city,start,copyId:token.current}); }
            catch (reason) {setError((reason as Error).message);setBusy(false);}
        }}>
            <label className="field">{t('出發日期')}
                <input type="date" value={start} required max="9999-12-29" disabled={busy}
                    onChange={e=>{setStart(e.target.value);token.current='';}}/>
            </label>
            <button className="button primary" disabled={busy || !start}><Check size={16}/>{t('另存為我的行程')}</button>
        </form>
    </dialog>;
}

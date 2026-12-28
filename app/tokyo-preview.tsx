'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { offsetDay } from '../lib/tokyo-demo';
import { continents } from '../lib/world-routes';
import { featured, samples, sampleCopy, sampleDuration, latestSampleStart, sampleStart, type City } from '../lib/trip-samples';
import { sampleImages } from '../lib/sample-images';
import { today } from '../lib/model';
import { useLanguage } from './language-provider';
import WorldMap from './world-map';
import styles from './tokyo-preview.module.css';

function preview(city:City) {
    const {trip,stops}=sampleCopy({city,start:'2027-01-01',copyId:'00000000-0000-4000-8000-000000000001'},'preview');
    const days = Array.from({length:sampleDuration(city)},(_,index) => stops.filter(s=>s.date===offsetDay(trip.start_date,index)));
    const routes = days.map(stops=>stops.map(s=>({
        id:s.id, trip_id:s.trip_id, date:s.date, city:trip.city, country:trip.country,
        name:s.title, lat:s.lat!, lng:s.lng!,
    })));

    return {days,routes,stops};
}
const groups = {精選範本: featured, ...continents};
type Group = keyof typeof groups;
const groupNames = Object.keys(groups) as Group[];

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
    const [group,setGroup]=useState<Group>('精選範本');
    const sample=samples[city];
    const {days,routes,stops}=useMemo(()=>preview(city),[city]);
    function choose(key:City) {
        setCity(key);
        setDay(0);
        setFocus('');
        setError('');
        token.current='';
        setStart(sampleStart(key,today(),seoulPresentation));
    }
    const [start,setStart] = useState(()=>sampleStart(city, today(), seoulPresentation));
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState('');
    useEffect(()=>{dialog.current?.showModal();},[]);
    const points = routes[day];
    const duration = days.length===2 ? t('2 天 1 夜') : t('{days} 天 {nights} 夜',{days:days.length,nights:days.length-1});
    const changeDay=(index:number)=>{setDay(index);setFocus('');};
    return <dialog ref={dialog} className={styles.preview} aria-labelledby="tokyo-title"
        onCancel={e=>{e.preventDefault(); if (!busy) onClose();}}>
        <header className={styles.header}>
            <div>
                <div className={styles.country}>{t(sample.country)} · {duration} · {t('{count} 站',{count:stops.length})}</div>
                <h2 id="tokyo-title">{t(sample.title)}</h2>
                <p className="helper">{city==='aq' ? t('極地航程示意，航線與登岸依船方及天候安排。') : t('範本預覽不會加入你的旅行或足跡。')}</p>
            </div>
            <button className="icon-button" aria-label={t('關閉')} onClick={onClose} disabled={busy}><X size={20}/></button>
        </header>
        <div className={styles.picker}>
            <select aria-label={t('依洲選擇範本')} value={group} disabled={busy}
                onChange={e=>{
                    const next=e.target.value as Group;
                    setGroup(next);
                    choose(groups[next][0]);
                }}>
                {groupNames.map(name=><option key={name} value={name}>{t(name)}</option>)}
            </select>
            <div className={styles.cities} key={group}>
                {groups[group].map(key=><button key={key} disabled={busy} aria-pressed={key===city}
                    onClick={()=>choose(key)}>{t(samples[key].city)}</button>)}
            </div>
        </div>
        <div className={styles.content}>
            <div className={styles.map}>
                <WorldMap fit places={points} route={points} numbers={Object.fromEntries(points.map((p,i)=>[p.id,i+1]))}
                    focus={points.find(p=>p.id===focus)} onSelectPlace={p=>setFocus(p.id)}/>
            </div>
            <section className={styles.schedule}>
                {days.length<=3 ? <div className={styles.days}>
                    {days.map((_,i)=><button key={i} aria-pressed={i===day} onClick={()=>changeDay(i)}>
                        {t('第 {day} 天',{day:i+1})}
                    </button>)}
                </div> : <div className={styles.dayPicker}>
                    <button className="icon-button" disabled={day===0} aria-label={t('前一天')}
                        onClick={()=>changeDay(day-1)}><ChevronLeft size={18}/></button>
                    <select aria-label={t('預覽日期')} value={day} onChange={e=>changeDay(Number(e.target.value))}>
                        {days.map((_,i)=><option value={i} key={i}>
                            {t('第 {day} 天',{day:i+1})} / {days.length}
                        </option>)}
                    </select>
                    <button className="icon-button" disabled={day===days.length-1} aria-label={t('後一天')}
                        onClick={()=>changeDay(day+1)}><ChevronRight size={18}/></button>
                </div>}
                {days[day].map((stop,i)=><button className={styles.stop} key={stop.id} aria-pressed={focus===stop.id} onClick={()=>setFocus(focus===stop.id?'':stop.id)}>
                    <span>{i+1}</span>
                    <time>{stop.time}</time>
                    <strong>{t(stop.title)}</strong>
                </button>)}
                {!!sample.pictures.length && <div className={styles.pictures}>{sample.pictures.filter(([index])=>days[day].includes(stops[index])).map(([index,key])=>{
                    const img=sampleImages[key];
                    return <figure key={key}>
                        <a href={img.url} target="_blank" rel="noreferrer" aria-label={t(stops[index].title)} style={{backgroundImage:'url('+img.path+')'}}/>
                        <figcaption>{img.author} · <a href={img.link} target="_blank" rel="noreferrer">{img.license}</a></figcaption>
                    </figure>;
                })}</div>}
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
                <input type="date" value={start} required max={latestSampleStart(city)} disabled={busy}
                    onChange={e=>{setStart(e.target.value);token.current='';}}/>
            </label>
            <button className="button primary" disabled={busy || !start}><Check size={16}/>{t('另存為我的行程')}</button>
        </form>
    </dialog>;
}

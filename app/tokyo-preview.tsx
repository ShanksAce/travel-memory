'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { tokyoStops, tokyoTrip, offsetDay } from '../lib/tokyo-demo';
import { today } from '../lib/model';
import { useLanguage } from './language-provider';
import WorldMap from './world-map';
import styles from './tokyo-preview.module.css';

const days = [0,1,2].map(index => tokyoStops.filter(s=>s.date===offsetDay(tokyoTrip.start_date,index)));
const routes = days.map(stops=>stops.map(s=>({
    id:s.id, trip_id:s.trip_id, date:s.date, city:tokyoTrip.city, country:tokyoTrip.country,
    name:s.title, lat:s.lat!, lng:s.lng!,
})));

export default function TokyoPreview({ onClose, onSave }: {
    onClose:()=>void;
    onSave:(data:{start:string; copyId:string})=>Promise<void>;
}) {
    const {t} = useLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const token = useRef('');
    const [day,setDay] = useState(0);
    const [focus,setFocus] = useState('');
    const [start,setStart] = useState(()=>offsetDay(today(),45));
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState('');
    useEffect(()=>{dialog.current?.showModal();},[]);
    const points = routes[day];
    return <dialog ref={dialog} className={styles.preview} aria-labelledby="tokyo-title"
        onCancel={e=>{e.preventDefault(); if (!busy) onClose();}}>
        <header className={styles.header}>
            <div>
                <h2 id="tokyo-title">{t('東京三日 · 13 站')}</h2>
                <p className="helper">{t('範本預覽不會加入你的旅行或足跡。')}</p>
            </div>
            <button className="icon-button" aria-label={t('關閉')} onClick={onClose} disabled={busy}><X size={20}/></button>
        </header>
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
            </section>
        </div>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <form className={styles.save} onSubmit={async event=>{
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            token.current ||= crypto.randomUUID();
            try { await onSave({start,copyId:token.current}); }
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

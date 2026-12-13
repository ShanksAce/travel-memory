'use client';

import { useLanguage } from './language-provider';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Bike, CarFront, Footprints, TrainFront, X } from 'lucide-react';
import type { Place, Itinerary } from '../lib/model';
import { readTransport, routeEndpoint, tokyoRouteOptions, routeModes, formatRouteDistance, type RouteMode, type RouteOption, type SavedTransport } from '../lib/transport';
import { transitDirections } from '../lib/directions';

export function PriorTransport({ plan }: { plan: SavedTransport | null }) {
    const { t, language } = useLanguage();
    if (!plan?.review) return null;
    const { option } = plan;
    return <div className="helper">
        <p>{t('路段已變更，請重新確認交通方式與時間。')}</p>
        <details>
            <summary>{t('查看原路段的交通紀錄')}</summary>
            <p>{[
                option.label && t(option.label),
                option.minutes != null && t('{count} 分鐘', { count: option.minutes }),
                option.distanceMeters != null && formatRouteDistance(option.distanceMeters, language),
            ].filter(Boolean).join(' · ')}</p>
            {option.steps.map((step, i) => <p key={i}>{plan.source === 'demo' ? t(step.detail) : step.detail}</p>)}
        </details>
    </div>;
}

export default function TransportSheet({ from, to, stop, demo, canQuery, onClose, onSave }: {
    from:Place; to:Place; stop:Itinerary; demo:boolean; canQuery:boolean; onClose:()=>void;
    onSave:(mode:string, plan:SavedTransport)=>Promise<void>;
}) {
    const { language, t } = useLanguage();
    const ref=useRef<HTMLDialogElement>(null);
    const stored=readTransport(stop.transport_plan);
    const saved=stored && !stored.review && stored.from===routeEndpoint(from)&&stored.to===routeEndpoint(to) ? stored : null;
    const isExample=demo&&from.name==='上野站'&&to.name==='淺草寺';
    const [tab,setTab]=useState<'routes'|'manual'>(saved?.source==='manual'||(stored?.review&&!isExample)?'manual':'routes');
    const initialMode = (Object.keys(routeModes) as RouteMode[]).find(key=>routeModes[key]===stop.transport_mode) || 'TRANSIT';
    const [mode,setMode]=useState<RouteMode>(initialMode);
    const [selected,setSelected]=useState(()=>Math.max(0,tokyoRouteOptions[initialMode].findIndex(p=>p.label===saved?.option.label)));
    const [warnings,setWarnings]=useState<string[]>([]);
    const icons = {DRIVE:CarFront,WALK:Footprints,BICYCLE:Bike,TRANSIT:TrainFront};
    const [live,setLive]=useState<RouteOption[]|null>(null);
    const [busy,setBusy]=useState(false), [message,setMessage]=useState('');
    const [departure,setDeparture]=useState('');
    const [preview,setPreview]=useState<number|null>(null);
    useEffect(()=>{ref.current?.showModal();},[]);
    async function query() {
        setBusy(true);setMessage('');setLive(null);setPreview(null);setWarnings([]);
        try {
            const response=await fetch('/api/transit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
                origin:{lat:from.lat,lng:from.lng},destination:{lat:to.lat,lng:to.lng},
                mode, departureTime:mode==='TRANSIT' && departure ? new Date(departure).toISOString() : undefined,
            })});
            const body=await response.json() as {options?:RouteOption[];warnings?:string[];error?:string};
            if(!response.ok) throw Error(body.error||t("目前無法查詢。"));
            setLive(body.options||[]);setWarnings(body.warnings||[]);if(!body.options?.length)setMessage(t("查不到這種交通方式的路線，可試其他方式或到 Google Maps 查看。"));
        } catch(e) {setMessage((e as Error).message);}
        finally{setBusy(false);}
    }
    async function save(mode:string,option:RouteOption,source:SavedTransport['source']) {
        setBusy(true);setMessage('');
        try {await onSave(mode,{from:routeEndpoint(from),to:routeEndpoint(to),source,option});}
        catch(e){setMessage((e as Error).message);setBusy(false);}
    }
    function manual(e:FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form=new FormData(e.currentTarget);
        const mode=String(form.get('mode')), value=String(form.get('minutes')), detail=String(form.get('instructions')).trim();
        void save(mode,{label:mode,minutes:value===''?null:Number(value),distanceMeters:form.get('distance')!==''?Math.round(Number(form.get('distance'))*1000):undefined,steps:detail?[{label:t("搭乘備註"),detail,minutes:null}]:[]},'manual');
    }
    const options=live || (isExample?tokyoRouteOptions[mode]:[]);
    return <dialog ref={ref} className="transport-sheet" aria-labelledby="transport-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
        <header><h2 id="transport-title">{t("交通方式")}</h2><button type="button" className="icon-button" aria-label={t("關閉交通方式")} onClick={onClose} disabled={busy}><X size={20}/></button></header>
        <div className="transport-body">
            <div className="transport-endpoints"><strong>{isExample ? t(from.name) : from.name}</strong><ArrowRight size={16}/><strong>{isExample ? t(to.name) : to.name}</strong></div>
            <PriorTransport plan={stored}/>
            <nav className="row" aria-label={t("交通面板")}><button className={'button'+(tab==='routes'?' primary':'')} aria-pressed={tab==='routes'} disabled={busy} onClick={()=>setTab('routes')}>{t("路線方案")}</button><button className={'button'+(tab==='manual'?' primary':'')} aria-pressed={tab==='manual'} disabled={busy} onClick={()=>setTab('manual')}>{t("自行註記")}</button></nav>
            {message && <p role="status">{t(message)}</p>}
            {tab==='routes' && <>
                <nav className="transport-modes" aria-label={t("選擇交通方式")}>{(Object.keys(routeModes) as RouteMode[]).map(key=>{const Icon=icons[key];return <button key={key} className={'button'+(mode===key?' primary':'')} aria-pressed={mode===key} disabled={busy} onClick={()=>{setMode(key);setLive(null);setMessage('');setWarnings([]);setSelected(Math.max(0,tokyoRouteOptions[key].findIndex(p=>p.label===saved?.option.label)));setPreview(null);}}><Icon size={16}/>{t(routeModes[key])}</button>;})}</nav>
                {isExample&&!live && <p className="helper">{t("這是東京範例，時間和距離都是預估值，未使用即時資料。選好路線就能存入行程。")}</p>}
                {canQuery && !isExample && <div className="transport-query">{mode==='TRANSIT' && <label className="field">{t("出發時間（選填，依裝置時區）")}<input type="datetime-local" value={departure} onChange={e=>setDeparture(e.target.value)}/></label>}<button className="button" disabled={busy} onClick={()=>void query()}>{busy?t("查詢中…"):t("查詢{mode}路線", { mode: t(routeModes[mode]) })}</button></div>}
                {!canQuery&&!isExample && <p>{t("先用 Google 地圖查路線，再到「自行註記」寫下你的安排。")}</p>}
                {live && <p className="helper">{t("路線資料：")}<span translate="no">Google Maps</span> · {t("即時路線僅供查看。想留下自己的安排，請到「自行註記」。")}</p>}
                {warnings.map((warning,i)=><p className="helper" key={i}>{warning}</p>)}
                <div className="transport-options">{options.map((p,i)=><article className={'transport-option'+(!live&&selected===i?' is-selected':'')} key={i}>
                    {!live && <label><input type="radio" name="route-choice" checked={selected===i} onChange={()=>setSelected(i)} disabled={busy}/> {t("選擇這個方案")}</label>}
                    <button className="text-button transport-option-title" aria-expanded={preview===i} onClick={()=>setPreview(preview===i?null:i)}>
                        {(()=>{const Icon=icons[mode];return <Icon size={18}/>;})()} {isExample ? t(p.label) : p.label} · {p.minutes===null?t("時間未提供"):t("{count} 分鐘", { count: p.minutes })}{p.distanceMeters!=null?' · '+formatRouteDistance(p.distanceMeters, language):''}{p.fare?' · '+p.fare:''}
                    </button>
                    {preview===i && <ol>{p.steps.map((step,j)=><li key={j}><strong>{isExample ? t(step.label) : step.label}{step.minutes!==null?' · '+t("{count} 分鐘", { count: step.minutes }):''}</strong><p>{isExample ? t(step.detail) : step.detail}</p></li>)}</ol>}
                </article>)}</div>
                {isExample&&!live && <button className="button primary" disabled={busy} onClick={()=>void save(routeModes[mode],options[selected],'demo')}>{t("儲存所選方案")}</button>}
            </>}
            {tab==='manual' && <form className="transport-query" onSubmit={manual}>
                <label className="field">{t("交通方式")}<select name="mode" required defaultValue={stored?.review ? '' : stop.transport_mode || "大眾運輸"}>{stored?.review && <option value="" disabled>{t("選擇交通方式")}</option>}{["大眾運輸","步行","開車","計程車","單車","飛機","其他"].map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label>
                <label className="field">{t("預估時間（分鐘）")}<input name="minutes" type="number" min={0} max={1440} defaultValue={stop.transport_minutes ?? ''}/></label>
                <label className="field">{t("距離（公里，選填）")}<input name="distance" type="number" min={0} max={40000} step="0.001" defaultValue={saved?.option.distanceMeters!=null?saved.option.distanceMeters/1000:''}/></label>
                <label className="field">{t("上車、下車與轉乘備註")}<textarea name="instructions" rows={3} maxLength={350} defaultValue={saved?.source==='manual'?saved.option.steps[0]?.detail:''}/></label>
                <button className="button primary" disabled={busy}>{t("儲存交通註記")}</button>
            </form>}
            <a className="text-button" href={transitDirections(from,to,mode)} target="_blank" rel="noreferrer">{t("在 Google Maps 查看路線 ↗")}</a>
        </div>
    </dialog>;
}

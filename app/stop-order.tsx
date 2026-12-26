'use client';

import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {ArrowDown, ArrowUp, ArrowUpDown, GripVertical} from 'lucide-react';
import type {Itinerary} from '../lib/model';
import {staleOrder} from '../lib/legs';
import {useLanguage} from './language-provider';
import styles from './stop-order.module.css';

type Props = {
    stops: Itinerary[];
    disabled: boolean;
    save: (original:string[],order:string[])=>Promise<void>;
    reload: ()=>Promise<boolean>;
};

export default function StopOrder({stops,disabled,save,reload}:Props) {
    const {t}=useLanguage();
    const dialog=useRef<HTMLDialogElement>(null);
    const list=useRef<HTMLOListElement>(null);
    const [draft,setDraft]=useState<Itinerary[]>([]);
    const [original,setOriginal]=useState<string[]>([]);
    const [dragged,setDragged]=useState('');
    const [saving,setSaving]=useState(false);
    const [error,setError]=useState('');
    const pointer=useRef<{id:number;stop:string;y:number;frame:number;before:Itinerary[]}|null>(null);
    const changed=draft.some((s,i)=>s.id!==original[i]);

    function finish(cancel=false) {
        if(!pointer.current) return;
        cancelAnimationFrame(pointer.current.frame);
        if(cancel) setDraft(pointer.current.before);
        pointer.current=null;
        setDragged('');
    }
    useEffect(()=>()=>{if(pointer.current) cancelAnimationFrame(pointer.current.frame);},[]);
    function move(id:string,index:number) {
        setDraft(rows=>{
            const from=rows.findIndex(s=>s.id===id);
            if(from<0 || index===from || index<0 || index>=rows.length) return rows;
            const next=[...rows];
            next.splice(index,0,...next.splice(from,1));
            return next;
        });
    }
    function drag(e:PointerEvent<HTMLButtonElement>,stop:string) {
        if(e.button!==0 || pointer.current || saving || !list.current) return;
        e.preventDefault();
        list.current.setPointerCapture(e.pointerId);
        setDragged(stop);
        pointer.current={id:e.pointerId,stop,y:e.clientY,frame:0,before:draft};
        function tick() {
            const p=pointer.current, el=list.current;
            if(!p || !el) return;
            const bounds=el.getBoundingClientRect();
            if(p.y<bounds.top+22) el.scrollTop-=6;
            if(p.y>bounds.bottom-22) el.scrollTop+=6;
            const rows=Array.from(el.children);
            const index=rows.findIndex(row=>row.getBoundingClientRect().bottom>=p.y);
            move(p.stop,index<0?rows.length-1:index);
            p.frame=requestAnimationFrame(tick);
        }
        tick();
    }
    async function commit() {
        if(saving || !changed) return;
        setSaving(true);
        setError('');
        try {
            await save(original,draft.map(s=>s.id));
            dialog.current?.close();
        } catch (e) {
            setError(e instanceof Error && e.message===staleOrder ? staleOrder : '儲存失敗，排序仍保留，請重試。');
        } finally { setSaving(false); }
    }
    if(stops.length<2) return null;
    return <>
        <button className="button" disabled={disabled} onClick={()=>{
            setOriginal(stops.map(s=>s.id));
            setDraft(stops);
            setError('');
            dialog.current?.showModal();
        }}><ArrowUpDown size={16}/>{t('調整順序')}</button>
        <dialog ref={dialog} className={styles.sheet} aria-labelledby="order-heading"
            onCancel={e=>{if(saving)e.preventDefault();}} onClose={()=>finish()}>
            <header><h2 id="order-heading">{t('調整順序')}</h2>
                <p>{stops[0].date} · {t('拖曳左側把手或使用箭頭。時間不變，變動的交通需重新確認。')}</p>
            </header>
            <ol ref={list} onPointerMove={e=>{
                if(pointer.current?.id===e.pointerId) pointer.current.y=e.clientY;
            }} onPointerUp={e=>{if(pointer.current?.id===e.pointerId) finish();}}
                onPointerCancel={()=>finish(true)} onLostPointerCapture={()=>finish()}>
                {draft.map((s,i)=><li key={s.id} className={dragged===s.id?styles.active:''}>
                    <button className={styles.grip} aria-label={t('拖曳排序')+' '+s.title} tabIndex={-1}
                        disabled={saving} onPointerDown={e=>drag(e,s.id)}><GripVertical size={20}/></button>
                    <div><small>{i+1} · {s.time || t('彈性')}</small><strong>{s.title}</strong></div>
                    <button aria-label={t('上移')+' '+s.title} disabled={saving||i===0} onClick={()=>move(s.id,i-1)}><ArrowUp size={18}/></button>
                    <button aria-label={t('下移')+' '+s.title} disabled={saving||i===draft.length-1} onClick={()=>move(s.id,i+1)}><ArrowDown size={18}/></button>
                </li>)}
            </ol>
            {error && <p role="alert">{t(error)}</p>}
            <footer>
                <button className="button" disabled={saving} onClick={()=>dialog.current?.close()}>{t('取消')}</button>
                {error===staleOrder
                    ? <button className="button primary" onClick={async()=>{if(await reload())dialog.current?.close();}}>{t('重新載入')}</button>
                    : <button className="button primary" disabled={!changed||saving||!!dragged} onClick={commit}>{t('儲存')}</button>}
            </footer>
        </dialog>
    </>;
}

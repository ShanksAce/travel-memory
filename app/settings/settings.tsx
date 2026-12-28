'use client';
import Link from 'next/link';
import PasswordField from '../password-field';
import { useState, useEffect, type FormEvent } from 'react';
import Avatar from '../avatar';
import {downloadFullBackup, readBackupData, restoreFullBackup} from '../../lib/backup-client';
import { accountRequest } from '../../lib/account-request';
import type {Data} from '../../lib/model';
import { useLanguage } from '../language-provider';
import LanguageSelect from '../language-select';
import { themes } from '../../lib/appearance';
function preference(key: 'theme' | 'motion', value: string) {
    document.documentElement.setAttribute('data-' + key, value);
    document.cookie = 'travel_' + key + '=' + value + '; Path=/; Max-Age=31536000; SameSite=Lax';
}

export default function Settings({ name, email, userId, guest = false, initialTheme, initialMotion }: {
    name: string;
    email: string;
    userId?: string;
    guest?: boolean;
    initialTheme: typeof themes[number]['id'];
    initialMotion: boolean;
}) {
    const { t } = useLanguage();
    const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState(''), [version, setVersion] = useState(0), [hasAvatar, setHasAvatar] = useState(true);
    const [section, setSection] = useState('appearance'), [theme, setTheme] = useState(initialTheme), [motion, setMotion] = useState(initialMotion), [displayName, setDisplayName] = useState(name);
    async function exportRecords() {
        setBusy(true); setError('');
        try { const data=await readBackupData(guest,userId); const url = URL.createObjectURL(new Blob([JSON.stringify({exported_at:new Date().toISOString(),note:t("包含文字紀錄與照片索引，照片原始檔需另外下載。"),...data as object},null,2)],{type:'application/json'})); const a=document.createElement('a'); a.href=url; a.download='travel-memory-'+new Date().toISOString().slice(0,10)+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); setMessage(t("已匯出文字紀錄與照片索引。")); }
        catch(e) { setError((e as Error).message); } finally {setBusy(false);}
    }
    const [backupTrip,setBackupTrip]=useState('');
    const [backupData,setBackupData]=useState<Data|null>(null);
    const [progress,setProgress]=useState('');
    function photoProgress(current:number,total:number) {
        setProgress(t('處理照片中（{current} / {total}）',{current,total}));
    }
    useEffect(()=>{
        if(section!=='data')return;
        let active=true;
        void readBackupData(guest,userId).then(data=>{if(active)setBackupData(data);})
            .catch(e=>{if(active)setError((e as Error).message);});
        return ()=>{active=false;};
    },[guest,userId,section]);
    const photos=backupData?.photos.filter(photo=>!backupTrip || photo.trip_id===backupTrip)??[];
    const size=(photos.reduce((total,photo)=>total+photo.size,0)/1048576).toFixed(1);
    async function fullBackup() {
        setBusy(true); setError(''); setMessage('');
        try {
            await downloadFullBackup({guest,userId,tripId:backupTrip,progress:photoProgress});
            setMessage(t("已下載完整旅行備份。"));
        } catch(error) {setError((error as Error).message);}
        finally {setBusy(false);setProgress('');}
    }
    async function restore(e:FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form=e.currentTarget, file=new FormData(form).get('backup');
        if(!(file instanceof File)||!file.size || busy)return;
        setBusy(true);setMessage('');setError('');setProgress(t('正在檢查備份…'));
        try {
            const result=await restoreFullBackup(file,guest,photoProgress,userId);
            const added = [
                result.trips && t("已新增 {count} 趟旅行。",{count:result.trips}),
                result.standalonePlaces && t("已新增 {count} 筆獨立足跡。",{count:result.standalonePlaces}),
            ].filter(Boolean).join(' ');
            setMessage(result.duplicate ? t("這份備份已還原過。") : added || t("已新增 {count} 趟旅行。",{count:0}));
            form.reset();
            setBackupData(await readBackupData(guest,userId));
        } catch(error){setError((error as Error).message);}
        finally{setBusy(false);setProgress('');}
    }
    async function send(url: string, init: RequestInit, success: string) {
        setBusy(true); setError(''); setMessage('');
        try { const response = await fetch(url, accountRequest(userId, init)); const result = await response.json() as { error?: string }; if (!response.ok) throw Error(result.error || t("操作失敗")); setMessage(success); return true; }
        catch (e) { setError((e as Error).message); return false; }
        finally { setBusy(false); }
    }
    async function save(e: FormEvent<HTMLFormElement>, action: 'name' | 'password') {
        e.preventDefault(); const form = e.currentTarget; const fields = Object.fromEntries(new FormData(form));
        if (action === 'password' && fields.password !== fields.confirm) { setError(t("兩次新密碼不一致。")); return; }
        const ok = await send('/api/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, action }) }, action === 'name' ? t("名稱已更新，返回旅行即可看到。") : t("密碼已更新，請重新登入。"));
        if (ok && action === 'name') setDisplayName(String(fields.name).trim());
        if (ok && action === 'password') window.location.replace('/signin');
    }
    return <main className="settings-page"><Link className="text-button" href="/" prefetch={false}>{t("← 返回行旅錄")}</Link><h1>{t("設定")}</h1><nav className="settings-nav" aria-label={t("設定分類")}>{[['appearance',t("外觀與動效")],['profile',t("個人資料")],['security',t("帳號安全")],['data',t("資料管理")]].filter(([id])=>!guest || id==='appearance'||id==='data').map(([id,label]) => <button key={id} disabled={busy} className={section===id?'button primary':'button'} aria-pressed={section===id} onClick={()=>{setSection(id);setError('');setMessage('');}}>{label}</button>)}</nav>
        {error && <div className="error-banner" role="alert">{t(error)}</div>}{message && <p role="status">{t(message)}</p>}
        <section hidden={section!=='appearance'} className="panel"><LanguageSelect map/><h2>{t("外觀主題")}</h2><p className="helper">{t("選好就會套用，這個瀏覽器會記住你的選擇。")}</p><div className="theme-grid">{themes.map(themeOption=><button key={themeOption.id} className={'theme-choice'+(theme===themeOption.id?' selected':'')} aria-pressed={theme===themeOption.id} onClick={()=>{setTheme(themeOption.id);preference('theme',themeOption.id);}}><span className="theme-swatches">{themeOption.colors.map(c=><span key={c} style={{background:c}}/>)}</span><strong>{t(themeOption.name)}</strong><small>{theme===themeOption.id?t("✓ 使用中"):t("套用主題")}</small></button>)}</div><label className="settings-toggle"><span>{t("介面動畫")}<small>{t("按鈕回彈、視窗開合與分頁切換")}</small></span><input type="checkbox" checked={motion} onChange={e=>{setMotion(e.target.checked);preference('motion',e.target.checked?'full':'reduce');}}/></label></section>
        <section hidden={section!=='profile'} className="panel"><h2>{t("頭貼")}</h2>{!guest && <Avatar name={displayName} version={version} removed={!hasAvatar} large/>}
            <label className="field">{t("上傳照片（JPEG、PNG、WebP，上限 2 MB）")}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async e => {
                const input = e.currentTarget; const file = input.files?.[0]; if (!file) return;
                if (file.size > 2 * 1024 * 1024) { setError(t("頭貼上限 2 MB。")); input.value = ''; return; }
                const form = new FormData(); form.set('file', file);
                if (await send('/api/account/avatar', { method: 'POST', body: form }, t("頭貼已更新。"))) { setHasAvatar(true); setVersion(v => v + 1); }
                input.value = '';
            }}/></label><button className="text-button" disabled={busy || !hasAvatar} onClick={async () => { if (await send('/api/account/avatar', { method: 'DELETE' }, t("已恢復預設頭貼。"))) setHasAvatar(false); }}>{t("移除頭貼")}</button></section>
        <form hidden={section!=='profile'} className="panel" onSubmit={e => void save(e, 'name')}><h2>{t("顯示名稱")}</h2><label className="field">{t("使用者名稱")}<input name="name" defaultValue={name} required maxLength={80} autoComplete="nickname"/></label><button className="button primary" disabled={busy}>{t("儲存名稱")}</button></form>
        <form hidden={section!=='security'} className="panel" onSubmit={e => void save(e, 'password')}><p>{t("登入帳號：")}{email}</p><h2>{t("修改密碼")}</h2><p className="helper">{t("更新後所有裝置都需要重新登入。")}</p><PasswordField className="field" label={t("目前密碼")} name="current" required maxLength={128} autoComplete="current-password"/><PasswordField className="field" label={t("新密碼（10–128 個字元）")} name="password" required minLength={10} maxLength={128} autoComplete="new-password"/><PasswordField className="field" label={t("再次輸入新密碼")} name="confirm" required minLength={10} maxLength={128} autoComplete="new-password"/><button className="button primary" disabled={busy}>{t("更新密碼")}</button></form>
        <section hidden={section!=='data'} className="panel">
            <h2>{t("下載完整旅行備份")}</h2>
            <p className="helper">{t("備份包含旅行、足跡與原始照片。")}</p>
            <label className="field">{t("備份範圍")}
                <select value={backupTrip} onChange={event=>setBackupTrip(event.target.value)} disabled={busy}>
                    <option value="">{t("所有旅行與足跡")}</option>
                    {backupData?.trips.map(trip=><option key={trip.id} value={trip.id}>{trip.title}</option>)}
                </select>
            </label>
            {backupData&&<p className="helper">{t("{count} 張照片",{count:photos.length})} · {size} MiB</p>}
            <button className="button primary" disabled={busy} onClick={fullBackup}>{t("下載完整旅行備份")}</button>
            {progress&&<p role="status">{progress}</p>}
            <h2>{t("還原備份")}</h2>
            <form onSubmit={restore}>
                <label className="field">{t("選擇備份檔（.tmbackup 或舊版 JSON）")}
                    <input name="backup" type="file" accept=".tmbackup,.json,application/json" required disabled={busy}/>
                </label>
                <p className="helper">{t("還原的旅行會另存為副本，原有紀錄會保留。")}</p>
                <button className="button" disabled={busy}>{t("還原備份")}</button>
            </form>
            <h2>{t("匯出旅行紀錄")}</h2>
            <p className="helper">{t("僅匯出文字與照片清單，無法用來還原旅行。")}</p>
            <button className="button" disabled={busy} onClick={exportRecords}>{t("匯出旅行紀錄")}</button>
        </section>
    </main>;
}


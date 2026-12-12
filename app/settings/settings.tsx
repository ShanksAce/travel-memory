'use client';
import PasswordField from '../password-field';
import { useState, useEffect, type FormEvent } from 'react';
import Avatar from '../avatar';
import {exportAccountBackup, restoreAccountBackup} from '../../lib/backup-client';
import {maxBackupBytes} from '../../lib/backup';
import {exportGuest} from '../../lib/guest';
import { useLanguage } from '../language-provider';
import LanguageSelect from '../language-select';
import { themes } from '../../lib/appearance';
export default function Settings({ name, email, guest = false, initialTheme, initialMotion }: {
    name: string;
    email: string;
    guest?: boolean;
    initialTheme: typeof themes[number]['id'];
    initialMotion: boolean;
}) {
    const { t } = useLanguage();
    const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState(''), [version, setVersion] = useState(0), [hasAvatar, setHasAvatar] = useState(true);
    const [section, setSection] = useState('appearance'), [theme, setTheme] = useState(initialTheme), [motion, setMotion] = useState(initialMotion), [displayName, setDisplayName] = useState(name);
    function preference(key: string, value: string) { document.documentElement.dataset[key] = value; document.cookie = 'travel_' + key + '=' + value + '; Path=/; Max-Age=31536000; SameSite=Lax'; }
    async function exportRecords() {
        setBusy(true); setError('');
        try { const r = guest ? null : await fetch('/api/data'); if (r && !r.ok) throw Error(t("無法匯出，請重新登入後再試。")); const data = guest ? await exportGuest() : await r!.json(); const url = URL.createObjectURL(new Blob([JSON.stringify({exported_at:new Date().toISOString(),note:t("包含文字紀錄與照片索引，照片原始檔需另外下載。"),...data as object},null,2)],{type:'application/json'})); const a=document.createElement('a'); a.href=url; a.download='travel-memory-'+new Date().toISOString().slice(0,10)+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); setMessage(t("已匯出文字紀錄與照片索引。")); }
        catch(e) { setError((e as Error).message); } finally {setBusy(false);}
    }
    const [backupTrip,setBackupTrip]=useState('');
    const [backupTrips,setBackupTrips]=useState<{id:string;title:string}[]>([]);
    useEffect(()=>{
        if(guest || section!=='data') return;
        const controller=new AbortController();
        void fetch('/api/data',{signal:controller.signal}).then(r=>r.ok?r.json():null).then(value=>{
            const data=value as {trips?:{id:string;title:string}[]}|null;
            if(data?.trips) setBackupTrips(data.trips);
        }).catch(()=>{});
        return ()=>controller.abort();
    },[guest,section]);
    async function fullBackup() {
        setBusy(true); setError(''); setMessage('');
        try {
            const blob=new Blob([JSON.stringify(await exportAccountBackup(backupTrip || undefined))],{type:'application/json'});
            if(blob.size>maxBackupBytes) throw Error(t("單份備份上限 32 MB。"));
            const url=URL.createObjectURL(blob);
            const link=document.createElement('a');
            link.href=url;link.download='travel-memory-backup.json';link.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            setMessage(t("已下載完整旅行備份。"));
        } catch(error) {setError((error as Error).message);}
        finally {setBusy(false);}
    }
    async function send(url: string, init: RequestInit, success: string) {
        setBusy(true); setError(''); setMessage('');
        try { const response = await fetch(url, init); const result = await response.json() as { error?: string }; if (!response.ok) throw Error(result.error || t("操作失敗")); setMessage(success); return true; }
        catch (e) { setError((e as Error).message); return false; }
        finally { setBusy(false); }
    }
    async function save(e: FormEvent<HTMLFormElement>, action: 'name' | 'password') {
        e.preventDefault(); const form = e.currentTarget; const fields = Object.fromEntries(new FormData(form));
        if (action === 'password' && fields.password !== fields.confirm) { setError(t("兩次新密碼不一致。")); return; }
        const ok = await send('/api/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, action }) }, action === 'name' ? t("名稱已更新，返回旅行即可看到。") : t("密碼已更新，請重新登入。"));
        if (ok && action === 'name') setDisplayName(String(fields.name).trim());
        if (ok && action === 'password') window.location.assign('/signin');
    }
    return <main className="settings-page"><a className="text-button" href="/">{t("← 返回行旅錄")}</a><h1>{t("設定")}</h1><nav className="settings-nav" aria-label={t("設定分類")}>{[['appearance',t("外觀與動效")],['profile',t("個人資料")],['security',t("帳號安全")],['data',t("資料管理")]].filter(([id])=>!guest || id==='appearance'||id==='data').map(([id,label]) => <button key={id} disabled={busy} className={section===id?'button primary':'button'} aria-pressed={section===id} onClick={()=>{setSection(id);setError('');setMessage('');}}>{label}</button>)}</nav>
        {error && <div className="error-banner" role="alert">{t(error)}</div>}{message && <p role="status">{t(message)}</p>}
        <section hidden={section!=='appearance'} className="panel"><LanguageSelect map/><h2>{t("外觀主題")}</h2><p className="helper">{t("選好就會套用，這個瀏覽器會記住你的選擇。")}</p><div className="theme-grid">{themes.map(themeOption=><button key={themeOption.id} className={'theme-choice'+(theme===themeOption.id?' selected':'')} aria-pressed={theme===themeOption.id} onClick={()=>{setTheme(themeOption.id);preference('theme',themeOption.id);}}><span className="theme-swatches">{themeOption.colors.map(c=><span key={c} style={{background:c}}/>)}</span><strong>{t(themeOption.name)}</strong><small>{theme===themeOption.id?t("✓ 使用中"):t("套用主題")}</small></button>)}</div><label className="settings-toggle"><span>{t("介面動畫")}<small>{t("按鈕回彈、視窗開合與分頁切換")}</small></span><input type="checkbox" checked={motion} onChange={e=>{setMotion(e.target.checked);preference('motion',e.target.checked?'full':'reduce');}}/></label></section>
        <section hidden={section!=='profile'} className="panel"><h2>{t("頭貼")}</h2><Avatar name={guest ? t("訪客") : displayName} version={version} removed={!hasAvatar} large/>
            <label className="field">{t("上傳照片（JPEG、PNG、WebP，上限 2 MB）")}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async e => {
                const input = e.currentTarget; const file = input.files?.[0]; if (!file) return;
                if (file.size > 2 * 1024 * 1024) { setError(t("頭貼上限 2 MB。")); input.value = ''; return; }
                const form = new FormData(); form.set('file', file);
                if (await send('/api/account/avatar', { method: 'POST', body: form }, t("頭貼已更新。"))) { setHasAvatar(true); setVersion(v => v + 1); }
                input.value = '';
            }}/></label><button className="text-button" disabled={busy || !hasAvatar} onClick={async () => { if (await send('/api/account/avatar', { method: 'DELETE' }, t("已恢復預設頭貼。"))) setHasAvatar(false); }}>{t("移除頭貼")}</button></section>
        <form hidden={section!=='profile'} className="panel" onSubmit={e => void save(e, 'name')}><h2>{t("顯示名稱")}</h2><label className="field">{t("使用者名稱")}<input name="name" defaultValue={name} required maxLength={80} autoComplete="nickname"/></label><button className="button primary" disabled={busy}>{t("儲存名稱")}</button></form>
        <form hidden={section!=='security'} className="panel" onSubmit={e => void save(e, 'password')}><p>{t("登入帳號：")}{email}</p><h2>{t("修改密碼")}</h2><p className="helper">{t("更新後所有裝置都需要重新登入。")}</p><PasswordField className="field" label={t("目前密碼")} name="current" required maxLength={128} autoComplete="current-password"/><PasswordField className="field" label={t("新密碼（10–128 個字元）")} name="password" required minLength={10} maxLength={128} autoComplete="new-password"/><PasswordField className="field" label={t("再次輸入新密碼")} name="confirm" required minLength={10} maxLength={128} autoComplete="new-password"/><button className="button primary" disabled={busy}>{t("更新密碼")}</button></form>
<section hidden={section!=='data'} className="panel"><h2>{t("資料管理")}</h2><p>{t("把旅行文字紀錄和照片清單存一份在身邊。")}</p><p className="helper">{guest ? t("訪客備份包含照片。登入後可從首頁匯入帳號。") : t("文字匯出不包含照片。完整旅行備份含原始照片，每份上限 32 MB。")}</p><button className="button" disabled={busy} onClick={exportRecords}>{t("匯出旅行紀錄")}</button>{!guest&&<>
    <label className="field">{t("備份範圍")}<select value={backupTrip} onChange={event=>setBackupTrip(event.target.value)} disabled={busy}><option value="">{t("所有旅行")}</option>{backupTrips.map(trip=><option key={trip.id} value={trip.id}>{trip.title}</option>)}</select></label>
    <button className="button primary" disabled={busy} onClick={fullBackup}>{t("下載完整旅行備份")}</button>
    <form onSubmit={async event=>{
        event.preventDefault();
        const form=event.currentTarget, file=new FormData(form).get('backup');
        if(!(file instanceof File)||!file.size)return;
        setBusy(true);setMessage('');setError('');
        try {const result=await restoreAccountBackup(file);setMessage(result.duplicate?t("這份備份已還原過。"):t("已新增 {count} 趟旅行。", { count: result.trips ?? 0 }));form.reset();}
        catch(error){setError((error as Error).message);}
        finally{setBusy(false);}
    }}><label className="field">{t("選擇旅行備份 JSON")}<input name="backup" type="file" accept=".json,application/json" required disabled={busy}/></label>
    <p className="helper">{t("還原的旅行會另存為副本，原有紀錄會保留。")}</p><button className="button" disabled={busy}>{t("還原備份")}</button></form>
    </>}</section>
    </main>;
}


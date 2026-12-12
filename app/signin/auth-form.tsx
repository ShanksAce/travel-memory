'use client';

import { useState, type ComponentPropsWithoutRef, type FormEvent } from 'react';
import { ChevronDown, Globe, LoaderCircle } from 'lucide-react';
import { authPath, type AuthMode } from '../../lib/auth-navigation';
import LanguageSelect from '../language-select';
import { useLanguage } from '../language-provider';
import PasswordField from '../password-field';
import styles from './auth-form.module.css';

type AuthFormProps = {
    mode: AuthMode;
    returnTo: string;
    google: boolean;
    notice?: string;
};

// In production vinext's Link intercepts the click before its router loads.
// Keep these links usable even if client-side routing fails.
function AuthLink({ href, children, ...props }: ComponentPropsWithoutRef<'a'>) {
    return <a href={href} {...props}>{children}</a>;
}

function GoogleIcon() {
    return <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.74 3.27-8.09Z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06a6.61 6.61 0 0 1-6.21-4.56H2.1v2.84A11 11 0 0 0 12 23Z"/>
        <path fill="#FBBC05" d="M5.79 14.08a6.68 6.68 0 0 1 0-4.16V7.08H2.1a11.02 11.02 0 0 0 0 9.84Z"/>
        <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1 11 11 0 0 0 2.1 7.08l3.69 2.84A6.61 6.61 0 0 1 12 5.36Z"/>
    </svg>;
}

export default function AuthForm({ mode, returnTo, google, notice }: AuthFormProps) {
    const { t } = useLanguage();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const login = mode === 'login';
    const googleParams = new URLSearchParams({ mode });
    if (returnTo !== '/') googleParams.set('return_to', returnTo);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        const values = Object.fromEntries(new FormData(event.currentTarget));
        try {
            const response = await fetch(`/api/auth/${mode}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(values),
            });
            const data = await response.json() as { error?: string };
            if (!response.ok) throw new Error(data.error || '操作失敗，請稍後再試。');
            window.location.assign(returnTo);
        } catch (err) {
            setError(err instanceof Error ? err.message : '操作失敗，請稍後再試。');
            setBusy(false);
        }
    }

    return <main className={styles.page}>
        <header className={styles.toolbar}>
            <AuthLink className={styles.brand} href="/" aria-label={t('行旅錄首頁')}>
                {t('行旅錄')}
            </AuthLink>
            <AuthLink className={styles.guest} href="/">
                {t('訪客模式')}
            </AuthLink>
            <div className={styles.language}>
                <Globe size={17} aria-hidden/>
                <LanguageSelect compact/>
                <ChevronDown size={15} aria-hidden/>
            </div>
        </header>

        <section className={styles.panel} aria-labelledby="auth-title">
            <header className={styles.copy}>
                <h1 id="auth-title">{login ? t('歡迎回來') : t('建立帳號')}</h1>
                <p>
                    {login ? t('還沒有帳號？') : t('已經有帳號？')}
                    <AuthLink href={authPath(login ? 'register' : 'login', returnTo)}>
                        {login ? t('立即註冊') : t('返回登入')}
                    </AuthLink>
                </p>
            </header>
            {notice && !error && <p className={styles.notice} role="status">{t(notice)}</p>}

            <form className={styles.form} onSubmit={submit}>
                {!login && <label>{t('顯示名稱')}
                    <input name="name" autoComplete="name" maxLength={80} required placeholder={t('怎麼稱呼你？')}/>
                </label>}
                <label>{t('電子郵件')}
                    <input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="you@example.com"/>
                </label>
                <PasswordField id={`${mode}-password`} className={styles.password} label={t('密碼')} name="password"
                    labelAction={login && <AuthLink href="/recover">{t('忘記密碼')}</AuthLink>}
                    autoComplete={login ? 'current-password' : 'new-password'} minLength={10} maxLength={128}
                    required placeholder={login ? t('請輸入密碼') : t('至少 10 個字元')}/>
                {error && <div className={styles.error} role="alert">{t(error)}</div>}
                <button type="submit" className={`button primary ${styles.submit}`} disabled={busy}>
                    {busy && <LoaderCircle size={17} className="spin" aria-hidden/>}
                    {login ? t('登入') : t('註冊')}
                </button>
            </form>

            {google && <>
                <div className={styles.divider}>{t('或')}</div>
                <a className={`button ${styles.google}`} href={`/api/auth/google?${googleParams}`}>
                    <GoogleIcon/> {login ? t('Google 登入') : t('Google 註冊')}
                </a>
            </>}
        </section>
    </main>;
}

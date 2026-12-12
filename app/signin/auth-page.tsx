import { redirect } from 'next/navigation';
import { getCurrentUser } from '../../lib/auth';
import { googleEnabled } from '../../lib/auth-config';
import { safeReturnTo, type AuthMode } from '../../lib/auth-navigation';
import AuthForm from './auth-form';

export type AuthPageProps = {
    searchParams: Promise<{ return_to?: string; google_error?: string; reset?: string }>;
};

export default async function AuthPage({ mode, searchParams }: AuthPageProps & { mode: AuthMode }) {
    const params = await searchParams;
    const returnTo = safeReturnTo(params.return_to);
    if (await getCurrentUser()) redirect(returnTo);

    const notice = params.google_error
        ? mode === 'login'
            ? 'Google 登入失敗，請使用帳號綁定的 Gmail 再試一次。'
            : 'Google 註冊失敗，請確認 Gmail 或改用已有的帳號登入。'
        : mode === 'login' && params.reset ? '密碼已更新，請登入。' : undefined;

    return <AuthForm key={mode} mode={mode} returnTo={returnTo} google={googleEnabled()} notice={notice}/>;
}

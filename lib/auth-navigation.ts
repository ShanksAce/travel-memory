export type AuthMode = 'login' | 'register';

export function safeReturnTo(value?: string | null) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
    try {
        const url = new URL(value, 'https://app.local');
        if (url.origin !== 'https://app.local' || url.pathname.startsWith('//')) return '/';
        return url.pathname + url.search + url.hash;
    } catch {
        return '/';
    }
}

export function authPath(mode: AuthMode, returnTo: string) {
    const path = mode === 'register' ? '/signup' : '/signin';
    return returnTo === '/' ? path : path + '?return_to=' + encodeURIComponent(returnTo);
}

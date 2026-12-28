export const accountChanged = '帳號已切換，請重新整理頁面。';

// The session is authoritative. Reject writes from a tab opened under a different account.
export function accountRequest(userId?: string, init: RequestInit = {}): RequestInit {
    if (!userId) return init;
    const headers = new Headers(init.headers);
    headers.set('X-Travel-User', userId);
    return {...init, headers};
}

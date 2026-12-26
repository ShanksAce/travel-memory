// Windows workerd can reset a pooled connection after an early 401/403 response.
// Use a fresh socket for isolated Windows tests. Never retry a write.
export async function fetch(url, init = {}) {
    if (process.platform === 'win32' && process.env.TRAVEL_TEST_STATE) {
        const headers = new Headers(init.headers);
        headers.set('Connection', 'close');
        init = {...init, headers};
    }
    try {
        return await globalThis.fetch(url, init);
    } catch (cause) {
        throw new Error((init.method || 'GET')+' '+new URL(url).pathname+' failed', {cause});
    }
}

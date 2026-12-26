import { deleteSessionFromRequest, expiredSessionCookie } from '../../lib/auth';
import { safeReturnTo } from '../../lib/auth-navigation';
import { ApiError, checkOrigin, failure } from '../../lib/server';

export async function GET(request: Request) {
    try {
        checkOrigin(request);
        if (request.headers.get('Sec-Fetch-Site') === 'cross-site') {
            throw new ApiError(403, '不允許跨網站操作。');
        }
        await deleteSessionFromRequest(request);
    } catch (error) {
        return failure(error);
    }
    const url = new URL(request.url);
    const target = new URL(safeReturnTo(url.searchParams.get('return_to')), url.origin);
    return new Response(null, {
        status: 303,
        headers: {
            Location: target.toString(),
            'Set-Cookie': expiredSessionCookie(request),
            'Cache-Control': 'no-store',
        },
    });
}

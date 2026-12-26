import { deleteSessionFromRequest, expiredSessionCookie } from '../../../../lib/auth';
import { checkOrigin, failure } from '../../../../lib/server';

export async function POST(request: Request) {
    try {
        checkOrigin(request);
        await deleteSessionFromRequest(request);
    } catch (error) {
        return failure(error);
    }
    return Response.json({ ok: true }, {
        headers: { 'Set-Cookie': expiredSessionCookie(request), 'Cache-Control': 'no-store' },
    });
}

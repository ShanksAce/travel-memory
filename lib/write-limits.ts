import { ApiError, bucket, db } from './server';

const minute = 60_000;
const maxBytes = 256 * 1024 * 1024;
const maxFiles = 2000;

// One atomic counter per scope. Refused requests never extend the window.
export async function throttle(scope: string, limit: number) {
    const now = Date.now();
    const accepted = await db().prepare(`INSERT INTO write_limits(scope,expires,count) VALUES(?,?,1)
        ON CONFLICT(scope) DO UPDATE SET
          count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,
          expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
        WHERE expires<=? OR count<? RETURNING count`)
        .bind(scope,now+minute,now,now,now,limit).first();
    if (!accepted) throw new ApiError(429,'操作太頻繁，請稍候一分鐘再試。');
}

export async function limitAuth(request: Request, kind: string, limit: number) {
    const ip = request.headers.get('cf-connecting-ip') || 'local';
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip));
    await throttle(kind+':'+Array.from(new Uint8Array(digest)).join('.'),limit);
    await db().prepare('DELETE FROM write_limits WHERE scope IN (SELECT scope FROM write_limits WHERE expires<=? LIMIT 32)')
        .bind(Date.now()).run();
}

// Serialize the R2 inventory check and write, including backup commits.
// Release only our own lease. A terminated worker cannot permanently block an account.
export async function mediaLease(user: string) {
    await throttle('media:'+user,60);
    const scope = 'lock:'+user, token = crypto.randomUUID(), now = Date.now();
    const acquired = await db().prepare(`INSERT INTO write_limits(scope,expires,count,token) VALUES(?,?,0,?)
        ON CONFLICT(scope) DO UPDATE SET expires=excluded.expires,token=excluded.token
        WHERE expires<=? RETURNING token`).bind(scope,now+5*minute,token,now).first();
    if (!acquired) throw new ApiError(409,'正在儲存其他檔案，請稍後重試。');
    return async () => {
        try { await db().prepare('DELETE FROM write_limits WHERE scope=? AND token=?').bind(scope,token).run(); }
        catch { console.warn('Media lease release deferred'); }
    };
}

export async function checkSpace(user: string, bytes: number, files: number, retryKey?: string, clean=false) {
    const prefix = user+'/';
    const expired: R2Object[] = [];
    let count=0, used=0, cursor: string | undefined;
    do {
        const page = await bucket().list({prefix,cursor});
        for (const object of page.objects) {
            if (object.key === retryKey) continue;
            count++;
            used += object.size;
            if (clean && object.key.startsWith(prefix+'backup/') &&
                /^backup\/[0-9a-f]{64}\/\d{1,3}-[0-9a-f]{64}\.(png|jpeg|webp)$/.test(object.key.slice(prefix.length)) &&
                object.uploaded.getTime() < Date.now()-7*86400000) expired.push(object);
        }
        cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    if (expired.length) {
        const rows = await db().prepare('SELECT object_key FROM photos WHERE instr(object_key,?)=1')
            .bind(prefix+'backup/').all<{object_key:string}>();
        const live = new Set(rows.results.map(row=>row.object_key));
        const stale = expired.filter(o=>!live.has(o.key)).slice(0,1000);
        if (stale.length) {
            await bucket().delete(stale.map(o=>o.key));
            for (const o of stale) { count--; used-=o.size; }
        }
    }
    if (used+bytes>maxBytes || count+files>maxFiles)
        throw new ApiError(413,'照片與備份上限為 256 MiB 或 2,000 個檔案，請先整理空間。');
}

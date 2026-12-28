import { throttle, mediaLease } from '../../../lib/write-limits';
import { z } from 'zod';
import { sampleCopy } from '../../../lib/trip-samples';
import { db, bucket, identity, ownTrip, checkOrigin, failure, ApiError } from '../../../lib/server';
import { stopRef, tripInput, placeInput, diaryInput, itineraryInput, taskInput, day } from '../../../lib/model';
import type { Itinerary } from '../../../lib/model';
import { legChanges, reorderDay, staleOrder } from '../../../lib/legs';
const envelope = z.object({
    action: z.enum(['save', 'delete', 'seed', 'reorder']),
    entity: z.enum(['trip', 'place', 'diary', 'itinerary', 'task', 'photo']).optional(),
    id: z.string().max(100).optional(), trip_id: z.string().max(100).optional(), data: z.unknown().optional(),
    import_id: z.string().uuid().optional(),
    if_unchanged: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional(),
});
const conflict = '帳號資料已變更，訪客紀錄仍保留，請重新匯入。';

// Only use columns from the parsed entity schema. SQLite IS also matches null coordinates.
function importGuard(columns: string[], expected: z.infer<typeof envelope>['if_unchanged']) {
    if (!expected) return { sql: '', values: [] };
    if (columns.some(column => !Object.hasOwn(expected, column))) throw new ApiError(400, conflict);
    return { sql: columns.map(column => ' AND ' + column + ' IS ?').join(''), values: columns.map(column => expected[column]) };
}
// Standalone and trip-linked visits share one client collection. The stored owner
// is always derived from the session or a verified trip, never from the payload.
async function placeAction(input: z.infer<typeof envelope>, userId: string, id: string) {
    const trip = input.trip_id ? await ownTrip(input.trip_id, userId) : null;
    const [table, owner, other] = input.trip_id
        ? ['places','trip_id','standalone_places']
        : ['standalone_places','user_id','places'];
    const ownerId = input.trip_id || userId;
    const where = ' WHERE id=? AND ' + owner + '=?';
    if (input.action === 'delete') {
        if (!input.id) throw new ApiError(400, '缺少紀錄 ID。');
        const result = await db().prepare('DELETE FROM ' + table + where).bind(id, ownerId).run();
        if (!result.meta.changes) throw new ApiError(404, '找不到這筆紀錄。');
        return Response.json({ok:true});
    }
    if (input.id && !await db().prepare('SELECT id FROM ' + table + where).bind(id, ownerId).first())
        throw new ApiError(404, '找不到這筆紀錄。');
    const data = placeInput.parse(input.data);
    if (trip && (data.date < String(trip.start_date) || data.date > String(trip.end_date)))
        throw new ApiError(400, '日期必須在旅行日期範圍內。');
    const columns = Object.keys(data), values = Object.values(data);
    if (input.id) {
        const guard = importGuard(columns, input.if_unchanged);
        const result = await db().prepare('UPDATE ' + table + ' SET ' + columns.map(k => k + '=?').join(',') + where + guard.sql)
            .bind(...values, id, ownerId, ...guard.values).run();
        if (!result.meta.changes) throw new ApiError(409, conflict);
    } else {
        // Check the other table in the same write so parallel imports cannot
        // create two different visits with a single public ID.
        const insert = 'INSERT INTO ' + table + '(id,' + owner + ',' + columns.join(',') + ') SELECT '
            + Array(columns.length + 2).fill('?').join(',') + ' WHERE NOT EXISTS (SELECT 1 FROM ' + other + ' WHERE id=?)'
            + ' ON CONFLICT(id) DO NOTHING';
        const result = await db().prepare(insert).bind(id, ownerId, ...values, id).run();
        if (!result.meta.changes) {
            const retry = importGuard(columns, data);
            if (!input.import_id || !await db().prepare('SELECT id FROM ' + table + where + retry.sql)
                .bind(id, ownerId, ...retry.values).first()) throw new ApiError(409, conflict);
        }
    }
    return Response.json({ok:true, id});
}
const tables = { diary: 'diaries', itinerary: 'itinerary', task: 'tasks', photo: 'photos' } as const;
export async function POST(req: Request) {
    let release: (() => Promise<void>) | undefined;
    try {
        checkOrigin(req);
        const user = await identity(req);
        await throttle('actions:'+user.userId,180);
        if (!req.headers.has('content-length')) throw new ApiError(411,'缺少資料長度，請重新送出。');
        const size = Number(req.headers.get('content-length') || 0);
        if (size > (req.headers.get('X-Travel-Import') === '1' ? 200000 : 50000))
            throw new ApiError(413, '文字資料過大。');
        const input = envelope.parse(await req.json());
        if (size > 50000 && !input.if_unchanged && !input.import_id) throw new ApiError(413, '文字資料過大。');
        if ((input.import_id && (input.id || input.action !== 'save')) || (input.if_unchanged && (!input.id || input.action !== 'save')))
            throw new ApiError(400, conflict);
        if(input.action==='delete' && (input.entity==='trip'||input.entity==='photo'))
            release=await mediaLease(user.userId);
        const id = input.id || input.import_id || crypto.randomUUID();
        if (input.action === 'seed') {
            const {trip,stops,photos,diaries,tasks} = sampleCopy(input.data,user.userId);
            const exists = await db().prepare('SELECT id FROM trips WHERE id=? AND user_id=?').bind(trip.id,user.userId).first();
            if (!exists) {
                await db().batch([
                    db().prepare('INSERT INTO trips(id,user_id,title,country,city,start_date,end_date,description,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
                        .bind(trip.id,user.userId,trip.title,trip.country,trip.city,trip.start_date,trip.end_date,trip.description,trip.created_at),
                    ...stops.map(s=>db().prepare('INSERT INTO itinerary(id,trip_id,date,time,category,title,note,cost,lat,lng,address,transport_mode,transport_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
                        .bind(s.id,trip.id,s.date,s.time,s.category,s.title,s.note,s.cost,s.lat,s.lng,s.address,s.transport_mode,s.transport_minutes)),
                    ...diaries.map(d=>db().prepare('INSERT INTO diaries(id,trip_id,stop_id,date,mood,title,body) VALUES(?,?,?,?,?,?,?)')
                        .bind(d.id,trip.id,d.stop_id,d.date,d.mood,d.title,d.body)),
                    ...tasks.map(t=>db().prepare('INSERT INTO tasks(id,trip_id,title,done) VALUES(?,?,?,0)').bind(t.id,trip.id,t.title)),
                    ...photos.map(p=>db().prepare('INSERT INTO photos(id,trip_id,stop_id,object_key,filename,content_type,size,date,city,country,lat,lng,source,caption) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
                        .bind(p.id,trip.id,p.stop_id,'/trip-samples/'+p.filename,p.filename,p.content_type,p.size,p.date,p.city,p.country,p.lat,p.lng,p.source,p.caption)),
                ]);
            }
            return Response.json({ok:true,id:trip.id});
        }
        if (input.action==='reorder') {
            if(!input.trip_id || input.entity!=='itinerary') throw new ApiError(400,staleOrder);
            await ownTrip(input.trip_id,user.userId);
            const list=z.array(z.string().min(1).max(150)).min(2);
            const {date,original,order}=z.object({date:day,original:list,order:list}).parse(input.data);
            await saveOrder(input.trip_id,date,original,order);
            return Response.json({ok:true});
        }
        if (!input.entity)
            throw new ApiError(400, '缺少操作類型。');
        if (input.entity === 'trip') {
            if (input.id)
                await ownTrip(id, user.userId);
            if (input.action === 'delete') {
                if (!input.id)
                    throw new ApiError(400, '缺少旅行 ID。');
                const keys = await db().prepare('SELECT object_key FROM photos WHERE trip_id=?').bind(id).all<{
                    object_key: string;
                }>();
                const privateKeys=keys.results.map(x=>x.object_key).filter(key=>!key.startsWith('/trip-samples/'));
                if (privateKeys.length) await bucket().delete(privateKeys);
                await db().prepare('DELETE FROM trips WHERE id=? AND user_id=?').bind(id, user.userId).run();
                return Response.json({ ok: true });
            }
            const t = tripInput.parse(input.data);
            if (input.id) {
                const dates = await db().batch(['places', 'diaries', 'itinerary'].map(table => db().prepare('SELECT date FROM ' + table + ' WHERE trip_id=? AND (date<? OR date>?) LIMIT 1').bind(id, t.start_date, t.end_date)));
                if (dates.some(x => x.results.length))
                    throw new ApiError(400, '新日期範圍未涵蓋現有打卡、日記或行程，請先調整這些紀錄。');
                const guard = importGuard(Object.keys(t), input.if_unchanged);
                const result = await db().prepare('UPDATE trips SET title=?,country=?,city=?,start_date=?,end_date=?,description=? WHERE id=? AND user_id=?' + guard.sql)
                    .bind(t.title, t.country, t.city, t.start_date, t.end_date, t.description, id, user.userId, ...guard.values).run();
                if (input.if_unchanged && !result.meta.changes) throw new ApiError(409, conflict);
            }
            else
                await db().prepare('INSERT INTO trips(id,user_id,title,country,city,start_date,end_date,description,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id, user.userId, t.title, t.country, t.city, t.start_date, t.end_date, t.description, new Date().toISOString()).run();
            return Response.json({ ok: true, id });
        }
        if (input.entity === 'place') return await placeAction(input, user.userId, id);
        if (!input.trip_id)
            throw new ApiError(400, '請先選擇旅行。');
        const trip = await ownTrip(input.trip_id, user.userId);
        const table = tables[input.entity];
        let oldDate: unknown;
        if (input.id) {
            const found = await db().prepare('SELECT * FROM ' + table + ' WHERE id=? AND trip_id=?').bind(id, input.trip_id).first();
            if (!found)
                throw new ApiError(404, '找不到這筆紀錄。');
            oldDate=found.date;
        }
        if (input.action === 'delete') {
            if (!input.id)
                throw new ApiError(400, '缺少紀錄 ID。');
            if (input.entity === 'photo') {
                const p = await db().prepare('SELECT object_key FROM photos WHERE id=? AND trip_id=?').bind(id, input.trip_id).first<{
                    object_key: string;
                }>();
                if (p && !p.object_key.startsWith('/trip-samples/'))
                    await bucket().delete(p.object_key);
            }
            const deletion = db().prepare('DELETE FROM ' + table + ' WHERE id=? AND trip_id=?').bind(id, input.trip_id);
            if (input.entity === 'itinerary') await writeStop(deletion, input.trip_id, id, null);
            else await deletion.run();
            return Response.json({ ok: true });
        }
        const schemas = { diary: diaryInput, itinerary: itineraryInput, task: taskInput, photo: z.object({ stop_id:stopRef, date: day, city: z.string().trim().min(1).max(160), caption: z.string().max(1000), country:z.string().trim().max(160).optional(),region:z.string().trim().max(160).optional() }) };
        if (input.entity === 'photo' && !input.id)
            throw new ApiError(400, '請使用相片上傳功能。');
        const data = schemas[input.entity].parse(input.data) as Record<string, string | number | null>;
        if(data.stop_id && !await db().prepare('SELECT id FROM itinerary WHERE id=? AND trip_id=?').bind(data.stop_id,input.trip_id).first())
            throw new ApiError(404,'找不到這筆紀錄。');
        if (input.entity==='itinerary' && !input.import_id && !input.if_unchanged) {
            delete data.sort_order;
            if(input.id && oldDate!==data.date) data.sort_order=null;
        }
        if (data.date && input.entity !== 'photo' && (data.date < String(trip.start_date) || data.date > String(trip.end_date)))
            throw new ApiError(400, '日期必須在旅行日期範圍內。');
        const cols = Object.keys(data), values = Object.values(data);
        const guard = importGuard(cols, input.if_unchanged);
        const save = input.id
            ? db().prepare('UPDATE ' + table + ' SET ' + cols.map(k => k + '=?').join(',') + ' WHERE id=? AND trip_id=?' + guard.sql).bind(...values, id, input.trip_id, ...guard.values)
            : db().prepare('INSERT INTO ' + table + '(id,trip_id,' + cols.join(',') + ') VALUES(' + Array(cols.length + 2).fill('?').join(',') + ')').bind(id, input.trip_id, ...values);
        // Imported stops already include all leg changes from the guest journal.
        if (input.entity === 'itinerary' && !input.import_id && !input.if_unchanged) await writeStop(save, input.trip_id, id, data);
        else {
            const result = await save.run();
            if (input.if_unchanged && !result.meta.changes) throw new ApiError(409, conflict);
        }
        return Response.json({ ok: true, id });
    }
    catch (e) {
        return failure(e);
    } finally { await release?.(); }
}

// Apply the whole day in one statement. Compare the snapshot inside SQLite too,
// so an intervening edit cannot leave a partially reordered day or stale legs.
async function saveOrder(tripId:string,date:string,original:string[],order:string[]) {
    const database=db();
    const {results}=await database.prepare('SELECT * FROM itinerary WHERE trip_id=? AND date=? ORDER BY rowid')
        .bind(tripId,date).all<Itinerary>();
    let changed;
    try { changed=reorderDay(results,original,order); }
    catch { throw new ApiError(409,staleOrder); }
    const prior=new Map(results.map(s=>[s.id,s]));
    const patch=changed.map(s=>({id:s.id,rank:s.sort_order,mode:s.transport_mode,minutes:s.transport_minutes,
        plan:s.transport_plan,before:prior.get(s.id)}));
    const columns=['sort_order','time','title','lat','lng','address','transport_mode','transport_minutes','transport_plan'];
    const match=columns.map(c=>"s."+c+" IS json_extract(p.value,'$.before."+c+"')").join(' AND ');
    const result=await database.prepare(`WITH patch AS MATERIALIZED (SELECT value,json_extract(value,'$.id') AS sid FROM json_each(?)),
        valid AS MATERIALIZED (SELECT 1 WHERE
          (SELECT count(*) FROM itinerary WHERE trip_id=? AND date=?)=? AND
          (SELECT count(*) FROM patch p JOIN itinerary s ON s.id=p.sid WHERE s.trip_id=? AND s.date=? AND ${match})=?)
        UPDATE itinerary SET sort_order=json_extract(p.value,'$.rank'),transport_mode=json_extract(p.value,'$.mode'),
          transport_minutes=json_extract(p.value,'$.minutes'),transport_plan=json_extract(p.value,'$.plan')
        FROM patch p, valid WHERE itinerary.id=p.sid AND itinerary.trip_id=? AND itinerary.date=?`)
        .bind(JSON.stringify(patch),tripId,date,patch.length,tripId,date,patch.length,tripId,date).run();
    if(result.meta.changes!==patch.length) throw new ApiError(409,staleOrder);
}

// Read only the old and new day. Commit the route change and its affected legs together.
async function writeStop(statement: D1PreparedStatement, tripId: string, id: string, change: Partial<Itinerary> | null) {
    const database = db();
    const { results } = await database.prepare(
        'SELECT * FROM itinerary WHERE trip_id=? AND (date=? OR date=(SELECT date FROM itinerary WHERE id=? AND trip_id=?)) ORDER BY rowid'
    ).bind(tripId, change?.date ?? '', id, tripId).all<Itinerary>();
    const writes = [statement];
    for (const [stopId, fields] of legChanges(results, id, change)) {
        const setters = Object.keys(fields).map(key => key + '=?').join(',');
        writes.push(database.prepare('UPDATE itinerary SET ' + setters + ' WHERE id=? AND trip_id=?')
            .bind(...Object.values(fields), stopId, tripId));
    }
    await database.batch(writes);
}

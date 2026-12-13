import { z } from 'zod';
import { tokyoCopy } from '../../../lib/tokyo-demo';
import { db, bucket, identity, ownTrip, checkOrigin, failure, ApiError } from '../../../lib/server';
import { tripInput, placeInput, diaryInput, itineraryInput, taskInput, day } from '../../../lib/model';
import type { Itinerary } from '../../../lib/model';
import { legChanges } from '../../../lib/legs';
const envelope = z.object({
    action: z.enum(['save', 'delete', 'seed']),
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
const tables = { place: 'places', diary: 'diaries', itinerary: 'itinerary', task: 'tasks', photo: 'photos' } as const;
export async function POST(req: Request) {
    try {
        checkOrigin(req);
        const user = await identity();
        const size = Number(req.headers.get('content-length') || 0);
        if (size > (req.headers.get('X-Travel-Import') === '1' ? 200000 : 50000))
            throw new ApiError(413, '文字資料過大。');
        const input = envelope.parse(await req.json());
        if (size > 50000 && !input.if_unchanged && !input.import_id) throw new ApiError(413, '文字資料過大。');
        if ((input.import_id && (input.id || input.action !== 'save')) || (input.if_unchanged && (!input.id || input.action !== 'save')))
            throw new ApiError(400, conflict);
        const id = input.id || input.import_id || crypto.randomUUID();
        if (input.action === 'seed') {
            const {trip,stops} = tokyoCopy(input.data,user.userId);
            const exists = await db().prepare('SELECT id FROM trips WHERE id=? AND user_id=?').bind(trip.id,user.userId).first();
            if (!exists) {
                await db().batch([
                    db().prepare('INSERT INTO trips(id,user_id,title,country,city,start_date,end_date,description,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
                        .bind(trip.id,user.userId,trip.title,trip.country,trip.city,trip.start_date,trip.end_date,trip.description,trip.created_at),
                    ...stops.map(s=>db().prepare('INSERT INTO itinerary(id,trip_id,date,time,category,title,note,cost,lat,lng,address,transport_mode,transport_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
                        .bind(s.id,trip.id,s.date,s.time,s.category,s.title,s.note,s.cost,s.lat,s.lng,s.address,s.transport_mode,s.transport_minutes)),
                ]);
            }
            return Response.json({ok:true,id:trip.id});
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
                if (keys.results.length)
                    await bucket().delete(keys.results.map(x => x.object_key));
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
        if (!input.trip_id)
            throw new ApiError(400, '請先選擇旅行。');
        const trip = await ownTrip(input.trip_id, user.userId);
        const table = tables[input.entity];
        if (input.id) {
            const found = await db().prepare('SELECT id FROM ' + table + ' WHERE id=? AND trip_id=?').bind(id, input.trip_id).first();
            if (!found)
                throw new ApiError(404, '找不到這筆紀錄。');
        }
        if (input.action === 'delete') {
            if (!input.id)
                throw new ApiError(400, '缺少紀錄 ID。');
            if (input.entity === 'photo') {
                const p = await db().prepare('SELECT object_key FROM photos WHERE id=? AND trip_id=?').bind(id, input.trip_id).first<{
                    object_key: string;
                }>();
                if (p)
                    await bucket().delete(p.object_key);
            }
            const deletion = db().prepare('DELETE FROM ' + table + ' WHERE id=? AND trip_id=?').bind(id, input.trip_id);
            if (input.entity === 'itinerary') await writeStop(deletion, input.trip_id, id, null);
            else await deletion.run();
            return Response.json({ ok: true });
        }
        const schemas = { place: placeInput, diary: diaryInput, itinerary: itineraryInput, task: taskInput, photo: z.object({ date: day, city: z.string().trim().min(1).max(160), caption: z.string().max(1000), country:z.string().trim().max(160).optional(),region:z.string().trim().max(160).optional() }) };
        if (input.entity === 'photo' && !input.id)
            throw new ApiError(400, '請使用相片上傳功能。');
        const data = schemas[input.entity].parse(input.data) as Record<string, string | number>;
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
    }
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

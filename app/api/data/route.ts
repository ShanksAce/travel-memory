import { db, identity, failure } from '../../../lib/server';
export async function GET(req?: Request) {
    try {
        const u = await identity(req);
        const result = await db().batch<Record<string, unknown>>([
            db().prepare('SELECT id,title,country,city,start_date,end_date,description,created_at FROM trips WHERE user_id=? ORDER BY start_date DESC').bind(u.userId),
            db().prepare(`SELECT p.id,p.trip_id,p.name,p.country,p.city,p.lat,p.lng,p.date
                FROM places p JOIN trips t ON p.trip_id=t.id WHERE t.user_id=?
                UNION ALL
                SELECT id,'' AS trip_id,name,country,city,lat,lng,date FROM standalone_places WHERE user_id=?`)
                .bind(u.userId,u.userId),
            ...['diaries', 'itinerary', 'tasks', 'photos'].map(table => db().prepare('SELECT c.* FROM ' + table + ' c JOIN trips t ON c.trip_id=t.id WHERE t.user_id=?').bind(u.userId))
        ]);
        const [trips, places, diaries, itinerary, tasks, photos] = result.map(x => x.results);
        return Response.json({ trips, places, diaries, itinerary, tasks, photos: photos.map(row => {
            const photo = { ...row };
            delete photo.object_key;
            return photo;
        }) }, { headers: { 'Cache-Control': 'no-store' } });
    }
    catch (e) {
        return failure(e);
    }
}

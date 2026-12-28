import { mediaLease, checkSpace, throttle } from '../../../lib/write-limits';
import { parse } from 'exifr';
import { z } from 'zod';
import { db, bucket, identity, ownTrip, checkOrigin, failure, ApiError } from '../../../lib/server';
import { reversePhotoLocation } from '../../../lib/photo-location';
import { nearestCity } from '../../../lib/cities';
import { day } from '../../../lib/model';
const guestPhoto = z.object({
    import_id: z.string().uuid(), date: day, city: z.string().trim().min(1).max(160),
    country: z.string().trim().max(160), region: z.string().trim().max(160), caption: z.string().max(1000),
    source: z.string().max(300).optional(),
});
export async function POST(req: Request) {
    let release: (() => Promise<void>) | undefined;
    try {
        checkOrigin(req);
        const user = await identity(req);
        await throttle('upload:'+user.userId,60);
        if (!req.headers.has('content-length')) throw new ApiError(411,'缺少資料長度，請重新送出。');
        if (Number(req.headers.get('content-length') || 0) > 13 * 1024 * 1024)
            throw new ApiError(413, '每張照片上限 12 MB。');
        const form = await req.formData();
        const imported = form.has('import_id') ? guestPhoto.parse(Object.fromEntries(form)) : null;
        const tripId = String(form.get('trip_id') || '');
        const trip = await ownTrip(tripId, user.userId);
        const stopId=String(form.get('stop_id') || '') || null;
        if(stopId && !await db().prepare('SELECT id FROM itinerary WHERE id=? AND trip_id=?').bind(stopId,tripId).first())
            throw new ApiError(404,'找不到這筆紀錄。');
        const file = form.get('file');
        if (!(file instanceof File) || !file.size || file.size > 12 * 1024 * 1024)
            throw new ApiError(400, '請上傳 12 MB 以內的 JPEG、PNG 或 WebP 照片。');
        const bytes = new Uint8Array(await file.arrayBuffer());
        let type = '';
        if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
            type = 'image/jpeg';
        else if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71)
            type = 'image/png';
        else if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP')
            type = 'image/webp';
        if (!type)
            throw new ApiError(400, '檔案內容不是支援的照片格式。');
        let exif: Record<string, unknown> = {};
        try {
            exif = await parse(bytes, { pick: ['DateTimeOriginal', 'CreateDate', 'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef'], gps: true }) || {};
        }
        catch { }
        const lat = typeof exif.latitude === 'number' && Number.isFinite(exif.latitude) && Math.abs(exif.latitude) <= 90 ? exif.latitude : null;
        const lng = typeof exif.longitude === 'number' && Number.isFinite(exif.longitude) && Math.abs(exif.longitude) <= 180 ? exif.longitude : null;
        const suggested = lat !== null && lng !== null ? nearestCity(lat, lng) : null;
        const taken = exif.DateTimeOriginal || exif.CreateDate;
        let date = String(form.get('date') || trip.start_date);
        let source = '手動日期／旅行地點';
        if (form.get('use_selected_date') !== '1' && taken instanceof Date && !isNaN(taken.getTime())) {
            date = [taken.getFullYear(), String(taken.getMonth() + 1).padStart(2, '0'), String(taken.getDate()).padStart(2, '0')].join('-');
            source = 'EXIF 拍攝日期';
        }
        if (imported) date = imported.date;
        day.parse(date);
        const location = form.get('lookup_region')==='1' && lat!==null && lng!==null ? await reversePhotoLocation(lat,lng) : null;
        const country = location?.country || suggested?.country || (lat===null || lng===null ? String(trip.country) : '');
        const region = location?.region || '';
        const city = location?.city || (suggested ? suggested.city : lat !== null && lng !== null ? '待確認地點' : String(form.get('city') || trip.city));
        if (location) source += '・GPS 地區反查';
        else if (suggested)
            source += '・GPS 鄰近城市（約 ' + suggested.km + ' km）';
        else if (lat !== null && lng !== null)
            source += '・GPS 已保留';
        if (date < String(trip.start_date) || date > String(trip.end_date))
            source += '・拍攝日期在旅行範圍外';
        // Guest dates can be manual even when the original file contains an EXIF date.
        if (imported?.source !== undefined) source = imported.source;
        // Never derive the R2 key from a client-provided ID, even when retrying an upload.
        const id = imported?.import_id ?? crypto.randomUUID();
        const key = user.userId + '/' + (imported ? crypto.randomUUID() : id);
        release = await mediaLease(user.userId);
        await checkSpace(user.userId,bytes.length,1,undefined,true);
        await bucket().put(key, bytes, { httpMetadata: { contentType: type } });
        try {
            await db().prepare('INSERT INTO photos(id,trip_id,object_key,filename,content_type,size,date,city,lat,lng,source,caption,country,region,stop_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
                .bind(id, tripId, key, file.name.slice(0, 200), type, file.size, date, imported?.city ?? city.slice(0, 160), lat, lng, source,
                    imported?.caption ?? '', imported?.country ?? country.slice(0,160), imported?.region ?? region,stopId).run();
        }
        catch (e) {
            // An interrupted D1 response may still have committed the import. Do not
            // delete the only copy of a photo referenced by a committed journal row.
            if (await db().prepare('SELECT id FROM photos WHERE id=? AND trip_id=? AND object_key=?')
                .bind(id, tripId, key).first()) return Response.json({ ok: true, id, date, city: imported?.city ?? city, source });
            await bucket().delete(key);
            throw e;
        }
        return Response.json({ ok: true, id, date, city: imported?.city ?? city, source });
    }
    catch (e) {
        return failure(e);
    } finally { await release?.(); }
}

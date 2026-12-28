import { fetch } from './local-http.mjs';
import sharp from 'sharp';
import {crc32} from 'node:zlib';
import exifr from 'exifr'; const {parse}=exifr;
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
// Deterministic synthetic JPEG. Coordinates are test data, not a user's location.
const plain=await sharp({create:{width:64,height:64,channels:3,background:'#146c79'}}).jpeg().toBuffer();
const tiff=Buffer.alloc(192);tiff.write('II',0);tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);tiff.writeUInt16LE(2,8);
function entry(offset,tag,type,count,value){tiff.writeUInt16LE(tag,offset);tiff.writeUInt16LE(type,offset+2);tiff.writeUInt32LE(count,offset+4);tiff.writeUInt32LE(value,offset+8)}
entry(10,0x8769,4,1,38);entry(22,0x8825,4,1,56);
tiff.writeUInt16LE(1,38);entry(40,0x9003,2,20,110);
tiff.writeUInt16LE(4,56);entry(58,1,2,2,78);entry(70,2,5,3,130);entry(82,3,2,2,69);entry(94,4,5,3,154);
tiff.write('2026:01:02 14:30:00\0',110,'ascii');
for(const [off,nums] of [[130,[35,40,30]],[154,[139,41,30]]])for(let i=0;i<3;i++){tiff.writeUInt32LE(nums[i],off+i*8);tiff.writeUInt32LE(1,off+i*8+4)}
const exif=Buffer.concat([Buffer.from('Exif\0\0'),tiff]),header=Buffer.alloc(4);header[0]=255;header[1]=225;header.writeUInt16BE(exif.length+2,2);
const jpeg=Buffer.concat([plain.subarray(0,2),header,exif,plain.subarray(2)]);
const parsed=await parse(jpeg,{pick:['DateTimeOriginal','CreateDate','GPSLatitude','GPSLongitude','GPSLatitudeRef','GPSLongitudeRef'],gps:true});
assert.ok(Math.abs(parsed.latitude-35.675)<.001);assert.ok(Math.abs(parsed.longitude-139.6916667)<.001);assert.equal(parsed.DateTimeOriginal.getFullYear(),2026);
await mkdir('tests/fixtures',{recursive:true});await writeFile('tests/fixtures/tokyo-exif.jpg',jpeg);
console.log('PASS JPEG EXIF fixture contains readable date and Tokyo GPS');
// Insert the same TIFF data into a PNG eXIf chunk after IHDR. The compressed
// colour profile is independent of date/GPS and must not require Node in a Worker.
const image = sharp({create:{width:64,height:64,channels:3,background:'#146c79'}});
const plainPng = await image.clone().withIccProfile('srgb').png().toBuffer();
assert.ok(plainPng.includes('iCCP'));
const chunk = Buffer.alloc(12+tiff.length);
chunk.writeUInt32BE(tiff.length,0);
chunk.write('eXIf',4,'ascii');
tiff.copy(chunk,8);
chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
const png = Buffer.concat([plainPng.subarray(0,33),chunk,plainPng.subarray(33)]);
const webp = await image.webp().toBuffer();
const base=process.env.TEST_BASE_URL||'http://127.0.0.1:5181';
const email='integration@travel-memory.test',password='integration-test-password';
const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({email,password})});
assert.equal(login.status,200);
const cookie=login.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');assert.ok(cookie);
const headers={Cookie:cookie,'Content-Type':'application/json',Origin:base};
let r=await fetch(base+'/api/actions',{method:'POST',headers,body:JSON.stringify({action:'save',entity:'trip',data:{title:'EXIF test',country:'日本',city:'大阪',start_date:'2026-01-01',end_date:'2026-01-03'}})});
const trip=await r.json();assert.ok(trip.id);
async function upload(bytes, type, name) {
    const form = new FormData();
    form.set('trip_id',trip.id);
    form.set('file',new Blob([bytes],{type}),name);
    const response = await fetch(base+'/api/photos',{method:'POST',headers:{Cookie:cookie,Origin:base},body:form});
    assert.equal(response.status,200,name);
    const saved = await response.json();
    const list = await fetch(base+'/api/data',{headers:{Cookie:cookie}});
    assert.equal(list.status,200);
    const stored = (await list.json()).photos.find(p => p.id === saved.id && p.trip_id === trip.id);
    assert.ok(stored,name);
    assert.equal(saved.date,stored.date);
    assert.equal(saved.city,stored.city);
    assert.equal(saved.source,stored.source);
    return stored;
}
try {
    for (const [type,bytes] of [['jpeg',jpeg],['png',png]]) {
        const photo = await upload(bytes,'image/'+type,'tokyo-exif.'+type);
        assert.equal(photo.city,'東京');
        assert.equal(photo.date,'2026-01-02');
        assert.match(photo.source,/EXIF.*GPS/);
        assert.ok(Math.abs(photo.lat-35.675)<.001 && Math.abs(photo.lng-139.6916667)<.001);
        console.log('PASS '+type.toUpperCase()+' upload reads EXIF date and GPS instead of trip defaults');
    }
    const fallback = await upload(webp,'image/webp','plain.webp');
    assert.equal(fallback.date,'2026-01-01');
    assert.equal(fallback.city,'大阪');
    assert.equal(fallback.lat,null);
    assert.equal(fallback.lng,null);
    assert.doesNotMatch(fallback.source,/EXIF|GPS/);
    console.log('PASS WebP without metadata uses trip defaults');
}
finally{await fetch(base+'/api/actions',{method:'POST',headers,body:JSON.stringify({action:'delete',entity:'trip',id:trip.id})})}

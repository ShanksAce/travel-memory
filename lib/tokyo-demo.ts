import { z } from 'zod';
import { day, daysBetween, type Itinerary, type Trip } from './model.ts';

const id = 'demo-tokyo-route-2026';
export const tokyoTrip: Trip = {
    id, title: '東京五日｜淺草、上野與澀谷', country: '日本', city: '東京',
    start_date: '2026-11-17', end_date: '2026-11-21', created_at: '2026-11-08T00:00:00Z',
    description: '示範行程。交通與停留時間是排程估算，實際班次請以地圖查詢為準。',
};

type Stop = [time:string, title:string, category:string, lat:number, lng:number, address:string, mode:string, minutes:number|null, note:string];
const days: Stop[][] = [
    [
        ["13:00", "東京車站", "交通", 35.6812, 139.7671, "東京 東京車站", "", null, "抵達後先寄放行李，從丸之內側出站。"],
        ["14:20", "KITTE 屋頂花園", "景點", 35.6798, 139.7649, "東京 KITTE 屋頂花園", "步行", 8, "從露台看車站紅磚立面。"],
        ["16:30", "丸之內仲通", "景點", 35.679, 139.7629, "東京 丸之內仲通", "步行", 8, "沿街散步，傍晚辦理入住。"],
    ],
    [
        ['09:00','上野站','交通',35.7138,139.7773,'東京都台東區上野','',null,'從上野出發。'],
        ['09:20','淺草寺','景點',35.7148,139.7967,'台東區淺草 2-3-1','大眾運輸',20,'東京 Metro 銀座線：上野 → 淺草，再步行到雷門。預留約 60 分鐘參觀。'],
        ['10:30','壽壽喜園 淺草本店','美食',35.7164,139.7957,'台東區淺草 3-4-3','步行',7,'抹茶冰淇淋，預留排隊時間。'],
        ['11:20','合羽橋道具街','景點',35.7140,139.7896,'台東區松が谷・西淺草','步行',13,'逛餐具、刀具與食品模型。'],
        ['13:20','東京晴空塔','景點',35.7101,139.8107,'墨田區押上 1-1-2','大眾運輸',30,'走到淺草站，搭都營淺草線往押上，再走到晴空塔城；可先午餐再逛。'],
    ],
    [
        ['09:30','上野恩賜公園','景點',35.7146,139.7745,'台東區上野公園','',null,'先在公園散步。'],
        ['10:10','東京國立博物館','景點',35.7189,139.7765,'台東區上野公園 13-9','步行',8,'預留 90 分鐘參觀。'],
        ['12:10','阿美橫丁','美食',35.7096,139.7747,'台東區上野 4 丁目','步行',18,'午餐與採買。'],
        ['14:00','秋葉原站 電氣街口','景點',35.6984,139.7727,'千代田區外神田','大眾運輸',15,'從御徒町搭 JR 山手線到秋葉原，出電氣街口。'],
    ],
    [
        ['09:30','明治神宮','景點',35.6764,139.6993,'澀谷區代代木神園町 1-1','',null,'從原宿站進入，沿參道走到正殿。'],
        ['10:55','竹下通','景點',35.6715,139.7040,'澀谷區神宮前 1 丁目','步行',18,'逛街並吃點心。'],
        ['12:15','表參道 Hills','景點',35.6671,139.7088,'澀谷區神宮前 4-12-10','步行',15,'午餐與建築巡禮。'],
        ['14:10','澀谷十字路口','景點',35.6595,139.7006,'澀谷站八公口','大眾運輸',15,'東京 Metro 銀座線：表參道 → 澀谷，再走到八公口。'],
    ],
    [
        ["09:30", "築地場外市場", "景點", 35.6655, 139.7707, "東京 築地場外市場", "", null, "早餐後取行李，視航班調整出發時間。"],
        ["12:00", "羽田機場", "交通", 35.5494, 139.7798, "東京 羽田機場", "大眾運輸", 60, "確認回程航廈並辦理報到。"],
    ],
];
export const tokyoDayCount = days.length;
export const tokyoStops: Itinerary[] = days.flatMap((stops,d) => stops.map(
    ([time,title,category,lat,lng,address,transport_mode,transport_minutes,note],i) => ({
        id:id+'-'+d+'-'+i, trip_id:id, date:'2026-11-'+(17+d), time,title,category,lat,lng,address,
        transport_mode,transport_minutes,note,cost:0,
    })
));

export function offsetDay(start: string, days: number) {
    return new Date(Date.parse(start + 'T00:00:00Z') + days * 86400000).toISOString().slice(0,10);
}

const templateInput = z.object({
    start:day.refine(value => value <= offsetDay('9999-12-31',1-tokyoDayCount)),
    copyId:z.string().uuid(),
});

// One copy per explicit save. Reusing the request ID on a network retry is safe.
export function tokyoCopy(payload:unknown, owner:string) {
    const {start,copyId} = templateInput.parse(payload);
    const id = 'tokyo-' + owner + '-' + copyId;
    const trip:Trip = {
        ...tokyoTrip, id, start_date:start, end_date:offsetDay(start,tokyoDayCount-1), created_at:new Date().toISOString(),
    };
    const stops = tokyoStops.map((stop,index)=>({
        ...stop, id:id + '-' + index, trip_id:id,
        date:offsetDay(start,daysBetween(tokyoTrip.start_date,stop.date)),
    }));
    return {trip,stops};
}

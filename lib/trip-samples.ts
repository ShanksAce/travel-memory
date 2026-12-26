import {z} from 'zod';
import {day, type Itinerary, type Photo} from './model.ts';
import {tokyoCopy, offsetDay} from './tokyo-demo.ts';
import {sampleImages} from './sample-images.ts';

export const cities=['tokyo','tainan','hongkong','kl','seoul'] as const;
export type City=typeof cities[number];
type Visit=[time:string,title:string,lat:number,lng:number,note:string,minutes?:number,mode?:string,cost?:number];
type Sample={
    title:string;city:string;country:string;offset:number;days:Visit[][];
    pictures:[number,keyof typeof sampleImages][];
    entries:[number,string,string][];
    tasks?:string[];
};
export const samples:Record<City,Sample>={
    tokyo:{title:'東京・城市漫遊',city:'東京',country:'日本',offset:-36,days:[],
        pictures:[[1,'18'],[5,'23'],[12,'19']],
        entries:[[1,'雷門前的第一張照片','仲見世的店家才剛拉開鐵門，熱騰騰的人形燒隔著紙袋暖了手。'],[12,'等一次綠燈','站在澀谷路口看人潮散開又聚起。這次把相機收起來，跟著大家走了一回。']]},
    tainan:{title:'台南・午後時光',city:'台南',country:'臺灣',offset:-23,
        days:[
            [['10:00','赤崁樓',22.9975,120.2025,'從石碑看府城的歷史。'],['11:30','水仙宮市場',22.9974,120.1981,'午餐・試一碗米糕。',10],['14:00','神農街',22.9976,120.1959,'沿老屋騎樓散步。',7]],
            [['10:00','台南孔廟',22.9904,120.2041,'在大成殿旁看老樹。'],['11:15','國立臺灣文學館',22.9922,120.2048,'留一小時看常設展。',5],['14:00','林百貨',22.9919,120.2025,'從頂樓往下逛。',6]],
            [['10:00','安平樹屋',23.0035,120.1593,'沿棧道看榕樹根。'],['11:30','安平古堡',23.0015,120.1606,'沿磚牆繞一圈。',8],['13:00','安平老街',23.0002,120.1614,'午餐・蝦捲和豆花。',5],['16:20','觀夕平台',22.9882,120.1475,'海邊等夕陽，帶件薄外套。',16,'計程車']]],
        pictures:[[0,'1'],[3,'9'],[5,'4'],[6,'0']],
        entries:[[1,'市場裡的午餐','米糕上鋪了一層魚鬆，旁邊的醃黃瓜很脆。原本只想墊胃，最後連湯也喝完了。'],[6,'樹根長成的牆','從木棧道往下看，樹根把倉庫的牆抱得很緊。下午的光剛好從屋頂空隙落進來。']]},
    hongkong:{title:'香港・維港夜色',city:'香港',country:'香港',offset:-10,
        days:[
            [['14:00','尖沙咀鐘樓',22.2936,114.1696,'從鐘樓開始走海濱。'],['15:30','香港藝術館',22.2936,114.172,'看看窗外的港島天際線。',6],['18:10','星光大道',22.2932,114.1744,'沿欄杆找喜歡的手印。',5]],
            [['10:00','天星碼頭',22.2934,114.1688,'搭往中環的渡輪。'],['10:30','中環碼頭',22.2875,114.1597,'下船後走行人天橋。',20,'大眾運輸'],['12:00','中環街市',22.2845,114.1556,'午餐・找一間茶餐廳。',16],['14:00','大館',22.2811,114.154,'看舊建築和展覽。',12]],
            [['10:00','香港公園',22.277,114.161,'沿水池散步。'],['14:00','山頂纜車總站',22.2777,114.159,'預留候車時間。',8],['17:00','太平山頂',22.2712,114.1499,'走到觀景處看入夜。',35,'大眾運輸']]],
        pictures:[[0,'12'],[2,'5'],[3,'22'],[9,'13']],
        entries:[[2,'海邊的藍調','天色還有一點藍，對岸辦公室已經亮起燈。欄杆旁的風比想像中大。'],[3,'短短一程船','坐在上層靠窗的位置，汽笛一響，鐘樓就慢慢退到了身後。'],[9,'等到燈亮','山上的雲散了一小會兒，剛好能認出昨天搭船的碼頭。']]},
    kl:{title:'吉隆坡・雙人之旅',city:'吉隆坡',country:'馬來西亞',offset:18,
        days:[
            [['10:00','雙峰塔',3.1579,101.7116,'兩人觀景預算，出發前確認時段。',0,'',1500],['12:00','陽光廣場',3.1572,101.7122,'午餐・兩人分食椰漿飯。',6,'步行',520],['16:00','吉隆坡城中城公園',3.1556,101.7144,'繞湖找拍合照的位置。',8]],
            [['09:30','獨立廣場',3.1487,101.6935,'早上避開日曬。'],['10:30','中央市場',3.1454,101.6953,'挑一對手工小物。',10,'步行',600],['12:30','茨廠街',3.1437,101.6972,'午餐・一起吃雲吞麵。',8,'步行',400],['15:00','鬼仔巷',3.1412,101.6975,'看巷內壁畫。',6]],
            [['08:30','黑風洞',3.2379,101.684,'穿方便爬樓梯的鞋。'],['12:30','吉隆坡中央車站',3.134,101.686,'預留轉車時間。',50,'大眾運輸',180],['14:00','小印度',3.1295,101.684,'午餐・香蕉葉飯。',12,'步行',450]]],
        pictures:[[2,'20'],[4,'17'],[7,'6']],entries:[],
        tasks:['確認兩人護照與入境規定','預約雙峰塔參觀時段','下載離線地圖','確認雙人房訂單與接機時間']},
    seoul:{title:'首爾・冬日散步',city:'首爾',country:'韓國',offset:-1,
        days:[
            [['09:30','光化門',37.576,126.9769,'看宮門彩繪。'],['10:20','景福宮',37.5796,126.977,'先確認開放日。',6],['14:00','北村韓屋村',37.5826,126.983,'遵守街區開放時段，保持安靜。',22]],
            [['09:30','清溪川',37.569,126.9787,'沿溪往東，留意結冰路面。'],['11:00','仁寺洞',37.574,126.985,'挑一張明信片。',18],['12:30','益善洞',37.5743,126.989,'午餐・熱湯和年糕。',9],['15:00','廣藏市場',37.5701,126.9995,'點心・分食綠豆煎餅。',17]],
            [['10:00','明洞聖堂',37.5632,126.9873,'從坡道慢慢走上去。'],['12:00','南大門市場',37.5592,126.9776,'午餐・試試刀切麵。',20],['16:00','首爾塔',37.5512,126.9882,'搭循環公車上山。',40,'大眾運輸']]],
        pictures:[[0,'11'],[2,'7'],[3,'8']],
        entries:[[0,'宮門下的風','光化門前的風把圍巾吹鬆了。抬頭才發現簷下有一整排細小的彩繪。'],[2,'屋簷的線條','在巷口停了一會兒，坡道兩側的屋瓦一路疊到遠處的高樓。'],[3,'沿著溪水醒來','今天沿清溪川散步，走到第一座橋時伸手捧住熱咖啡，手指才暖起來。']]}
};

// Apply the presentation date only to the preview's editable default, never to saved trips.
export function sampleStart(city: City, today: string, seoulPresentation = false) {
    return seoulPresentation && city === 'seoul' ? '2027-01-05' : offsetDay(today, samples[city].offset);
}

export function sampleCopy(input:unknown, owner:string) {
    const {city,start,copyId}=z.object({city:z.enum(cities).default('tokyo'),start:day.refine(d=>d<='9999-12-29'),copyId:z.string().uuid()}).parse(input);
    const sample=samples[city];
    const base=tokyoCopy({start,copyId},owner);
    const id=city==='tokyo'?base.trip.id:city+'-'+owner+'-'+copyId;
    const trip={...base.trip,id,city:sample.city,country:sample.country,title:sample.title};
    const stops:Itinerary[]=city==='tokyo'?base.stops:sample.days.flatMap((visits,d)=>visits.map(([time,title,lat,lng,note,minutes,mode,cost],i)=>({
        id:id+'-'+d+'-'+i,trip_id:id,date:offsetDay(start,d),time,title,lat,lng,note,cost:cost??0,
        category:/午餐|點心/.test(note)?'美食':/站$|碼頭$/.test(title)?'交通':'景點',
        transport_mode:i?(mode||'步行'):'',transport_minutes:i?minutes??null:null,address:sample.city+' '+title
    })));
    const shared={trip_id:id,city:trip.city,country:trip.country};
    const photos:Photo[]=sample.pictures.map(([index,key],i)=>{
        const image=sampleImages[key],stop=stops[index];
        return {...shared,id:id+'-p'+i,stop_id:stop.id,date:stop.date,lat:stop.lat!,lng:stop.lng!,
            size:image.size,filename:image.path.split('/').pop()!,content_type:'image/jpeg',region:'',
            source:[image.author,image.license,image.url,image.link].join(' · '),caption:'示範素材 · '+stop.title};
    });
    const diaries=sample.entries.map(([index,title,body],i)=>({id:id+'-d'+i,trip_id:id,stop_id:stops[index].id,
        date:stops[index].date,title,body,mood:['平靜','開心','感動'][i]}));
    const tasks=(sample.tasks??[]).map((title,i)=>({id:id+'-t'+i,trip_id:id,title,done:0}));
    return {trip,stops,photos,diaries,tasks};
}

# 行旅錄 Travel Memory
互動式旅遊規劃與足跡紀錄系統。資訊工程專題可展示版本，預設繁中，另支援簡中、英、日、韓文。

## 已實作
- 受邀 Gmail 註冊、既有帳號登入、HttpOnly Session Cookie、伺服器端資料隔離及 IndexedDB 訪客模式。
- 建立、編輯、刪除旅行，依日期自動區分即將出發、旅行中、回憶收藏。
- 在「我的旅行 → 旅行足跡」新增、搜尋及管理足跡。可以單獨記錄到訪城市，也能選一趟旅行來關聯。
- 原始照片上傳與下載；讀取 EXIF 拍攝日期／GPS、鄰近城市建議、日期／城市相簿、手動更正。
- 心情日記、每日行程拖曳與按鈕排序、站點照片與日記、交通與住宿備忘、預估花費（新台幣）。
- 出發倒數、準備清單與完成率、旅行統計。
- 搜尋、文字紀錄 JSON 匯出、示範旅行。
- 桌機／手機版面，錯誤提示，表單日期及權限驗證。

詳見 [最新功能與限制](IMPLEMENTATION_STATUS.md) 及 [交接入口](HANDOFF.md)。

## Windows 本機預覽

依賴已安裝時雙擊 Preview.cmd，會套用本機遷移並透過 Vite 啟動只監聽 127.0.0.1 的開發服務。檢查成功後會嘗試開啟預設瀏覽器（CI 除外）。若未開啟，查看 work/preview-start.log 中是否有 Local preview OK，再於同一台電腦開啟 http://127.0.0.1:5181/demo/tokyo 。保留視窗，Ctrl+C 停止。健康檢查只代表相同執行環境能連線。

依序執行 `npm run test:local` 和 `npm run test:built`，分別驗證開發版與建置版的 API、EXIF、帳號及資料隔離。兩者共用 127.0.0.1:8791，每次建立獨立 D1、R2 和測試資料。建置版另檢查每個前端 JS 檔不超過 500 kB。請勿將寫入測試指向個人預覽。

本機另有 Chrome 和可由 Node 載入的 `playwright-core` 時，可依序執行 `npm run test:local -- --cities` 和 `npm run test:built -- --cities`。兩者在原驗收後加跑[首次載入](tests/startup.mjs)、[城市壓力](tests/city-stress.mjs)與[足跡操作](tests/footprint-ui.mjs)測試，使用獨立瀏覽器、合成旅行與隔離帳號。測試使用本機提供的地圖樣式，仍載入真實地圖程式和 Worker。連線中止 `WSASend #10053` 會使測試失敗。

模擬部署切換請用兩份獨立建置及 `npm run test:switch -- <舊版 dist 目錄>`，詳見[部署與切換驗收](docs/DEPLOYMENT.md)。此測試只連本機。

5181 與 5173 各有獨立瀏覽器訪客資料。從舊網址匯出完整備份後可在新網址還原。Windows 可使用 Configure-Resend.cmd 在本機填入已驗證的寄件地址及 Resend 金鑰。輸入 Gmail 時會改用 onboarding@resend.dev 測試寄件，收件人限 Resend 帳號本人。設定存入 Git 忽略的 .dev.vars，重啟預覽後生效。

## 本機開啟
需要 Node.js 22.13+（CI 使用 Node.js 24）與 npm。

基本功能可不設定外部服務。需要時複製 .env.example 為 .dev.vars，依 [部署設定](docs/DEPLOYMENT.md) 填入本機專用值。勿覆蓋既有設定。

首次安裝與建立本機資料庫：
```powershell
npm ci
npm run db:local
npm run dev -- --hostname 127.0.0.1
```

瀏覽器開啟終端顯示的網址，通常為 `http://127.0.0.1:5181/`。可直接使用訪客模式，資料只留在目前瀏覽器。登入後使用本機 D1 和 R2 模擬環境，與正式站分開。

只有列入伺服器 `GOOGLE_SIGNUP_ALLOWLIST` 的已驗證 Gmail 能從 `/signup` 註冊，首位帳號也適用。空白或未設定時不接受新帳號。既有帳號可從 `/signin` 登入，移出邀請名單不會撤銷帳號。名單只放在本機 `.dev.vars` 或 Worker Secret，使用逗號分隔完整地址。

正式建置：
```powershell
npm run typecheck
npm run build
```

如果 Windows 的 npm 捷徑報錯，可使用：
```powershell
node "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js" run dev -- --hostname 127.0.0.1
```

## 資料儲存
- 本機 D1／R2 模擬資料：`.wrangler/state`
- 正式網站：Cloudflare D1／R2
- `.wrangler/state` 不提交 Git，也不會自動同步到正式網站。
- 「設定 → 資料管理」選「所有旅行與足跡」會包含獨立足跡，即使沒有旅行也能使用。選單趟旅行只會備份該趟旅行及其關聯資料。完整備份 `.tmbackup` 含原始照片，請妥善保管。每份最多 1,000 張照片，每張上限 12 MiB，文字與索引上限 32 MiB。
- 訪客可在本機還原，登入後可在帳號中還原。還原會建立副本，帳號還原中斷後可重選同一份檔案續傳。舊版含原圖的 JSON 備份也可還原。一般 JSON 匯出只含文字與照片清單，無法還原。

從舊的 ChatGPT Sites 預覽環境切換到獨立網站時，舊環境帳號 ID 與新的獨立帳號不同，因此舊網站的私人資料不會自動併入新帳號。若有需要保留的舊資料，先使用既有匯出／下載功能備份。

## Cloudflare 自動部署
[正式網站](https://travel-memory.uniworld.workers.dev/) 使用 Workers、D1、R2。推送 main 會觸發部署，僅修改根目錄 Markdown 或 docs/ 時除外。

第一次啟用只需要在 GitHub repository 設定兩個 Secrets：
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Cloudflare API Token 請限制在實際部署所需的帳號與 Workers/D1/R2 權限，不要寫進程式碼、`.env` 或文件。

部署流程：
```text
push main
→ GitHub Actions 安裝套件
→ typecheck / domain tests / build
→ 查找或建立 D1、R2 並綁定
→ 用現行 Worker 同時提供新舊兩版前端檔案
→ 連續驗證兩版檔案後才套用 D1 migrations
→ 切換新版 Worker，複驗新版首頁和兩版檔案
```

若 GitHub Secrets 尚未設定，部署 workflow 會安全略過 Cloudflare deployment，不會讓 secret 出現在 log。

## CI
Pull Request 與 `main` push 會執行：
```text
npm ci
npm run typecheck
npm run lint  # 非阻擋
npm test
npm run build
npm run db:local
npm run dev -- --hostname 127.0.0.1  # 背景啟動並等待就緒
npm run test:integration
npm run test:exif
npm run test:account
```

整合測試會使用專用測試帳號，建立測試旅行並在結束時刪除旅行資料。僅應對測試／本機環境執行。

## Authentication
獨立登入不再依賴 ChatGPT Sites header。

- 密碼：PBKDF2-SHA-256 + 每位使用者獨立 salt，不儲存明文密碼。
- Session：32-byte 隨機 token；資料庫只保存 token 的 SHA-256 hash。
- Cookie：HttpOnly、SameSite=Lax；HTTPS 正式環境加上 Secure。
- 登入防護：以電子郵件 + IP 的雜湊鍵做 15 分鐘失敗次數限制。
- API：每次以 session 解析使用者，再對 Trip 與相關資源做 ownership 驗證。

## 技術
React／TypeScript、Vinext App Router、Cloudflare Workers、D1、R2、Drizzle migrations、Leaflet、MapLibre、OpenFreeMap／OpenStreetMap、Zod、exifr。

主要位置：
- `app/travel-app.tsx`：主要互動介面
- `app/world-map.tsx`：世界地圖
- `app/api`：後端 Route Handlers
- `lib/auth.ts`：獨立帳號、密碼、Session、登入節流
- `lib/server.ts`：API 共用的 DB、R2、身份與 ownership 檢查
- `db/schema.ts`：資料表定義
- `drizzle/`：D1 migrations
- `wrangler.jsonc`：Cloudflare bindings

## 文件
- [專案原始規格與目前進度](docs/PROJECT_CONTEXT.md)
- [實作狀態](IMPLEMENTATION_STATUS.md)
- [更新紀錄](CHANGELOG.md)
- [專題報告](docs/專題報告.md)
- [展示流程](docs/展示流程.md)
- [發表材料、架構與 ER 圖](docs/發表材料.md)
- [口試說明](docs/口試說明.md)
- [v0.5.3 測試摘要](IMPLEMENTATION_STATUS.md#release-1967dbc) · [API 整合測試明細](docs/test-results.json)
- [資料與授權](docs/資料與授權.md)

## 版本管理
`v0.5.3` 修正手機橫向和桌面的地球邊框，沿用 v0.5.2 的單排城市列、旅行總趟數與 3D 地名點選，詳見[更新紀錄](CHANGELOG.md)。比對部署版本時請使用提交編號，歷史紀錄見[交接摘要](HANDOFF.md)。程式版本與正式網站中的旅行資料分開保存。回復程式版本不會自動回復或刪除 D1／R2 中的使用者資料。

## 已知界線
這是可運作的專題版本，並非完成商用驗證的服務。GPS 分類使用 54 個城市的離線中心點，最近距離小於 50 公里才提供鄰近城市建議；可另行勾選 Photon 約略座標反查，無法辨識照片裡的景點。不含 AI 圖像辨識。沒有 GPS 時不猜測位置。到訪統計合併已出發旅行的主要城市及手動足跡。單獨上傳照片不會增加到訪數。

線上地圖底圖需要網路，範本圖片由網站提供。每次最多 20 張照片，每張 12 MiB。HEIC 請先轉 JPEG。每趟最多 366 天。倒數使用台北日曆日期，照片 EXIF 無時區時保留相機記錄的日期。尚未完成正式商用等級的壓力測試與電子郵件驗證。

期末展示請用 [首爾展示預覽](http://127.0.0.1:5181/demo/tokyo?presentation=seoul)。首爾預填 2027 年 1 月 5 日至 7 日，日期可改，按下「另存為我的行程」才會新增。從一般入口再次開啟範本時，仍依當天日期計算。

訪客與登入者都能從 `/demo/tokyo` 預覽旅行範本。預設顯示五組精選，從選單切換七大洲可查看全部 21 組。每趟 2～11 天，4 天以上可用下拉選單直接跳至指定日。另存時依出發日自動計算結束日，先前另存的旅行保留原行程。預覽不影響統計。按「另存為我的行程」後，主要城市從出發日（台北時間）起計入足跡，過去已另存的旅行也適用。

「我的旅行」搜尋框旁可切換排序。「依日期」預設按出發日由新到舊。「依地區」先將相同國家或地區排在一起，再將主要城市相同的旅行排在一起。各組按最新出發日排列，組內也由新到舊。

在「我的旅行」標題右側點「旅行足跡」，即使還沒有旅行也能使用。「新增足跡」預設不綁定旅行。選擇旅行後，可記下同趟旅途中到訪的不同國家或城市，日期須在旅行範圍內。刪除旅行會一併移除該趟的關聯足跡，獨立足跡會保留。

在足跡清單可依國家、城市或旅行名稱搜尋，也可篩選獨立或已連結旅行的足跡。每次到訪都保留日期，同一城市只計一座。未來日期到當天才列入統計。獨立足跡不增加旅行天數。自動顯示的主要城市隨旅行更新，請使用「編輯旅行」修正。

首頁在地圖下方用一排顯示最近到訪的城市，最多六座。點「＋另外 N 個城市」可依國家或地區搜尋完整清單。旅行統計中的「旅行趟數」只計算已出發的旅行。同一趟跨城只算一次，獨立足跡不計入趟數。

3D 地球會錯開鄰近城市的名稱。點選地名、城市標籤或地圖標記時，只有一趟旅行就直接開啟。有多趟時會顯示名稱與日期供選擇。若同城也有獨立足跡，會另外列出。地圖優先採用手動座標，缺少座標的城市會標示「待定位」，仍計入到訪統計。

### 即時大眾運輸查詢

本機 `/demo/tokyo` 可用免登入的估算方案試用比較、查看步驟與儲存。
一般旅行支援自行註記與 Google Maps 導航。要啟用站內即時查詢，需啟用 Google Routes API、設定帳務與 API 配額，並把受限 API 金鑰以 Worker secret `GOOGLE_ROUTES_API_KEY` 注入。僅登入帳號可使用即時查詢。
正式啟用前應備妥服務政策要求的使用條款、隱私政策與標示。即時結果只在交通側欄顯示，不寫入資料庫或畫在 OpenStreetMap 上；自行註記與示範方案可儲存。

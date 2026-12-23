# 行旅錄 Travel Memory
互動式旅遊規劃與足跡紀錄系統。資訊工程專題可展示版本，預設繁中，另支援簡中、英、日、韓文。

## 已實作
- 首位擁有者註冊、獨立登入、HttpOnly Session Cookie、後端旅行歸屬檢查及 IndexedDB 訪客模式。
- 建立、編輯、刪除旅行，依日期自動區分即將出發、旅行中、回憶收藏。
- 互動世界地圖、點選位置打卡、城市快速定位、足跡編輯。
- 原始照片上傳與下載；讀取 EXIF 拍攝日期／GPS、鄰近城市建議、日期／城市相簿、手動更正。
- 心情日記、每日行程、交通與住宿備忘、預估花費（新台幣）。
- 出發倒數、準備清單與完成率、旅行統計。
- 搜尋、文字紀錄 JSON 匯出、示範旅行。
- 桌機／手機版面，錯誤提示，表單日期及權限驗證。

詳見 [最新功能與限制](IMPLEMENTATION_STATUS.md) 及 [交接入口](HANDOFF.md)。

## Windows 本機預覽

依賴已安裝時雙擊 Preview.cmd，會套用本機遷移並透過 Vite 啟動只監聽 127.0.0.1 的開發服務。檢查成功後會嘗試開啟預設瀏覽器（CI 除外）。若未開啟，查看 work/preview-start.log 中是否有 Local preview OK，再於同一台電腦開啟 http://127.0.0.1:5181/demo/tokyo 。保留視窗，Ctrl+C 停止。健康檢查只代表相同執行環境能連線。

執行 npm run test:local 會在 127.0.0.1:8791 啟動 Vite 與 Cloudflare 本機模擬，按順序驗證 API、EXIF 及帳號。每次使用 work/verification-* 內獨立的 D1、R2 和測試輸出。請勿將單項測試指向 5181 個人預覽。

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

瀏覽器開啟終端顯示的網址，通常為 `http://127.0.0.1:5181/`。首次使用時，從登入頁（`/signin`）點「立即註冊」前往 `/signup` 建立本機擁有者帳號。已有帳號時請直接登入。帳號與旅行資料都儲存在本機 D1 模擬環境。

啟用 Google 後，只有註冊頁的「Google 註冊」能在空白資料庫建立首位擁有者。登入頁的「Google 登入」只接受與既有擁有者相符的已驗證 Gmail。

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
- 「設定 → 資料管理」可備份全部旅行或單趟旅行。完整備份 `.tmbackup` 含原始照片，請妥善保管。每份最多 1,000 張照片，每張上限 12 MiB，文字與索引上限 32 MiB。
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
→ 套用 D1 migrations
→ Wrangler 部署 Worker
→ workers.dev 固定 HTTPS 網址更新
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
React／TypeScript、Vinext App Router、Cloudflare Workers、D1、R2、Drizzle migrations、Leaflet／OpenStreetMap、Zod、exifr。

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
- [測試紀錄](docs/test-results.json)
- [資料與授權](docs/資料與授權.md)

## 版本管理
本版為 `v0.3.5`。程式版本與正式網站中的旅行資料分開保存；回復程式版本不會自動回復或刪除 D1／R2 中的使用者資料。

## 已知界線
這是可運作的專題版本，並非完成商用驗證的服務。GPS 分類使用約 50 個城市的離線中心點，50 公里內才提供鄰近城市建議；可另行勾選 Photon 約略座標反查，無法辨識照片裡的景點。不含 AI 圖像辨識。沒有 GPS 時不猜測位置。主畫面統計以手動打卡為準，上傳照片不會自動宣告曾經到訪某國家。

地圖底圖與東京示意照片需要網路。每次最多 20 張照片，每張 12 MiB。HEIC 請先轉 JPEG。每趟最多 366 天。倒數使用台北日曆日期，照片 EXIF 無時區時保留相機記錄的日期。尚未完成正式商用等級的壓力測試與電子郵件驗證。

訪客和登入者都可以開啟 `/demo/tokyo` 預覽東京三日 13 站範本。選擇出發日期並按「另存為我的行程」後才會建立一趟旅行，範本不會新增到訪紀錄。

### 即時大眾運輸查詢

本機 `/demo/tokyo` 可用免登入的估算方案試用比較、查看步驟與儲存。
一般旅行支援自行註記與 Google Maps 導航。要啟用站內即時查詢，需啟用 Google Routes API、設定帳務與 API 配額，並把受限 API 金鑰以 Worker secret `GOOGLE_ROUTES_API_KEY` 注入。僅登入帳號可使用即時查詢。
正式啟用前應備妥服務政策要求的使用條款、隱私政策與標示。即時結果只在交通側欄顯示，不寫入資料庫或畫在 OpenStreetMap 上；自行註記與示範方案可儲存。

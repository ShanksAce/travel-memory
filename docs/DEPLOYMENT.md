# Travel Memory 獨立部署

## 目標

Travel Memory 不再依賴 ChatGPT Sites，正式環境改為：

```text
GitHub main
→ GitHub Actions
→ Cloudflare Workers
→ D1（帳號與旅行資料）
→ R2（原始照片）
```

手機、平板與電腦都使用同一個固定 HTTPS 網址。

## 一次性設定

### 1. Cloudflare Account ID

登入 Cloudflare Dashboard，取得要部署到的 Account ID。

### 2. 建立 API Token

建立專門給 GitHub Actions 使用的 Cloudflare API Token。權限只開啟 Travel Memory deployment 所需的 Workers、D1、R2 存取，並限制到指定 account。

不要把 token 貼進：
- Git commit
- README
- `.env`
- issue / PR comment
- ChatGPT 對話

### 3. GitHub Repository Secrets

到 repository：

`Settings → Secrets and variables → Actions`

新增：
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

只需要設定一次。

## 自動部署

推送 main 或手動觸發均會啟動部署。使用 paths-ignore 後，僅變動根目錄 *.md 或 docs/** 的推送仍跑 CI，但略過部署。修改工作流程本身會觸發部署。未經同步指示不得推送。

1. Node 24 安裝依賴。缺任一部署 Secret 時略過後續部署，須確認 Deploy Worker 步驟。
2. 獨立執行型別檢查、單元測試及建置。CI 平行執行，整合測試不阻擋部署。
3. 查找或建立 travel-memory-db 和 travel-memory-photos，寫入建置後的 Wrangler 設定。
4. 讀取單一現行 Worker 的模組和公開靜態檔。用現行 Worker 同時提供新舊兩版前端檔案，首頁仍使用舊版。
5. 每隔 30 秒檢查一次首頁、清單及兩版所有檔案的狀態、類型、大小與 SHA-256。連續通過 3 次才套用 D1 遷移並執行 Deploy Worker。最多嘗試 7 次。
6. 確認新版首頁及兩版檔案連續通過 2 次檢查，再比對同一提交的 CI 與部署紀錄，唯讀驗收[正式站](https://travel-memory.uniworld.workers.dev/)。

## 版本切換與失敗處理

[發布流程](../.github/workflows/deploy.yml)依序執行，避免兩個作業同時覆蓋正式站。[準備程式](../scripts/release.mjs)需能使用既有權杖讀取 [Worker 版本與模組](https://developers.cloudflare.com/api/workers/versions/methods/get/)。只把程式模組放在過渡版的 server 目錄。公開清單 `/travel-assets.json` 只記錄當版有雜湊檔名的前端檔案、大小與摘要。首度導入沒有清單時，從現有首頁追蹤實際使用的腳本、樣式、延後載入檔案及地圖 Worker。不可重建舊提交來猜檔名。

- 找不到現行版本、流量分配給多個版本、清單與模組不符或檔案驗證失敗時，停止切換，查明原因後用乾淨建置重試。初次建立全新空站需另行規劃。
- 過渡版驗證失敗時，保留原首頁，不執行後續遷移或切換。新版已切換後若最終驗證失敗，作業會標示失敗，先核對現行版本、資源和 D1 相容性，再決定是否回復至過渡版。沒有自動回滾資料庫。
- 只保留本次與前一版資源。更早的分頁可能需要重新載入。連續檢查可降低[版本不一致](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/)的風險，無法代表所有節點。手動單獨上傳新版會略過保護。
- 優先使用 GitHub 工作流程。手動 `npm run deploy` 也會執行兩步切換，需同樣的 Cloudflare 憑證及正確的 `D1_DATABASE_ID`、`D1_DATABASE_NAME`、`R2_BUCKET_NAME`，不會代為套用遷移。僅在明確授權正式部署後使用。

## 本機切換驗收

在兩個獨立目錄分別建置前後版本。保留舊目錄的 dist，於新目錄使用 Node 24、Chrome 及可由 Node 載入的 playwright-core，執行 `npm run test:switch -- "../old/dist"`。兩份原生建置須有不同的入口檔名，勿傳入含已合併清單的目錄。

測試透過本機 Miniflare 啟動舊版、新版、過渡版與完成切換的新版，模擬 Cloudflare 版本回應並封鎖對外請求。先確認直接交換兩版檔案會發生 404，再驗證不同版本首頁、已開啟分頁、東京範本、地圖、匿名存取與清單輪替。測試不需要正式憑證或真實使用者資料。

## Cloudflare bindings

`wrangler.jsonc`：

- `DB` → D1
- `BUCKET` → R2

程式端使用：

```ts
import { env } from 'cloudflare:workers';
```

正式資源 ID 不需要寫入程式碼。Wrangler 支援以 draft binding 自動 provision resource。

## Migration

本專案 migration 放在：

`drizzle/`

本機：

```bash
npm run db:local
```

正式環境由已授權的部署流程使用 dist/server/wrangler.json 套用遷移。請勿在原始設定尚未綁定正式資源時手動執行。

## 第一次部署後

在 GitHub Actions 的 `Deploy to Cloudflare` log 中取得 Workers deployment URL，通常會是 Cloudflare 提供的 `workers.dev` HTTPS 網址。

把該網址：
- 加到手機書籤
- 作為測試／展示固定入口
- 記錄到 README（若要固定展示）

## 舊 ChatGPT Sites 資料

新的獨立帳號與舊 ChatGPT Sites 身份 ID 不相同，因此舊環境的私人資料不會自動對應到新帳號。

需要保留舊資料時：
1. 在舊網站匯出 JSON 文字紀錄。
2. 另外下載需要保留的照片原始檔。
3. 在新網站建立獨立帳號。
4. 後續再實作正式 import / migration 工具；在工具完成以前，不應直接修改 production D1 嘗試硬搬 user_id。

## 故障排除

### Workflow 顯示 deployment skipped

確認 GitHub Actions Secrets 已有：
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

### Worker 可以開但登入／資料 API 失敗

檢查 D1 migration 是否成功執行，以及 `DB` binding 是否存在。

### 照片上傳失敗

檢查 `BUCKET` R2 binding，以及 Cloudflare account 是否可使用 R2。

### 不要做

- 不要把 API Token commit 到 repository。
- 不要在未備份情況下 drop production table。
- 不要 force push 來處理 deployment 問題。
- 不要把 production D1 當本機測試 DB 使用。

## 帳號復原與 Google 登入

在 Cloudflare Worker 設定以下環境變數。正式站的 APP_ORIGIN 為 https://travel-memory.uniworld.workers.dev（不加結尾斜線）。

| 變數 | 用途 |
|---|---|
| GOOGLE_ROUTES_API_KEY | 選用，僅登入者可查詢。啟用前確認費用、配額與服務條款 |
| APP_ORIGIN | 固定站點來源 |
| GOOGLE_CLIENT_ID | Google OAuth 網頁應用程式用戶端 ID |
| GOOGLE_CLIENT_SECRET | Google OAuth 用戶端密鑰，設為 Worker Secret |
| GOOGLE_SIGNUP_ALLOWLIST | Worker Secret，逗號分隔的完整 Gmail 地址。留空或未設定時禁止新註冊，包含首位帳號 |
| RESEND_API_KEY | Resend 寄信金鑰，設為 Worker Secret |
| RECOVERY_FROM_EMAIL | Resend 已驗證的寄件地址 |

Google OAuth 的授權重新導向 URI 為 APP_ORIGIN 加上 /api/auth/google/callback。本機設定存入 Git 忽略的 .dev.vars。既有帳號可用相符的已驗證 Gmail 登入。重設密碼連結 30 分鐘失效、限用一次。Resend 測試寄件只能寄給帳號本人。

開放新帳號前，先核對 Google OAuth 發布狀態、授權網域、回呼網址和測試者資格，再檢查 Workers、D1、R2 實際用量及儲存桶的公開存取狀態。應用程式邀請名單與 Google 測試者名單分開管理。本站只要求 `openid email`，符合 [Google 基本身分範圍例外](https://support.google.com/cloud/answer/15549945?hl=en)。若將來新增授權範圍，請重新核對測試者限制。未獲授權時維持名單空白，保留既有登入與訪客模式。

依 v0.5.0 的交接紀錄，正式 D1 已至 0009。版本切換修正沒有新增遷移。下次發布前再比對實際遷移紀錄，僅在授權發布後套用。

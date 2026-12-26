# 行旅錄交接摘要 · v0.4.0

這是交接時的快照。新對話請先核對 Git 和實際程式，再決定哪些工作仍待處理。若版本已前進，請保留新進度。

## 接手入口

- 每次開始先讀專案內的 `docs/local-handoff/Travel-Memory-Handoff.md` 與 `docs/local-handoff/Travel-Memory-Semester-Final-Plan.md`，再看本庫 AGENTS.md、此檔與 IMPLEMENTATION_STATUS.md。原始來源保留唯讀。
- 程式位於 `travel-memory/`，遠端為 [ShanksAce/travel-memory](https://github.com/ShanksAce/travel-memory) 的 main。[正式網站](https://travel-memory.uniworld.workers.dev/) 使用 Cloudflare Workers。
- 先執行 `git status -sb`、`git fetch origin`、`git rev-list --left-right --count HEAD...origin/main`、`git diff`，另查未追蹤檔案及暫存區。保留本機修改，不強制覆蓋。舊 TODO 與規格文件僅供參考，請用 CHANGELOG.md、程式和測試核對完成度。

## 12/23 新工作副本

- 以此工作副本的差異為準。上層長版交接是移轉快照。勿以舊目錄或 ZIP 覆蓋此處。v0.3.5 加入純文件略過部署規則。
- 12/24 恢復 5181 及原有本機 Google OAuth 設定，已驗證 302 回呼網址。使用者確認 Google 首次註冊登入成功，本機 D1 查得一個已綁定帳號及一個未過期工作階段。正式站未驗證。預覽使用 Vite。保留 5173 的訪客資料。本機 Resend 已設定為測試寄件，獨立測試信已確認收件。隔離帳號使用模擬郵件完成密碼重設及重新登入，使用者已確認本機實際收信並完成密碼重設，重設紀錄已清除，現有一個有效工作階段。依使用者決定保留 Google Maps 導航，不開通 Routes 計費或正式寄件網域。本機資料庫無帳號時須先用 Google 註冊。
- 本機 typecheck、44 項測試、build、六份本機遷移通過。以記憶體 SQLite 重建後，11 張表的欄位名稱與 SQL 型別均符合宣告。未改正式資料。
- Windows 受限環境啟動前可將 WRANGLER_REGISTRY_PATH、XDG_CONFIG_HOME 和 WRANGLER_LOG_PATH 分別指向工作副本內 work/registry、work/config 及 work/wrangler.log 的絕對路徑。由 Windows 檔案總管在完整專案內雙擊 Preview.cmd。啟動紀錄在 work/preview-start.log，未納入 Git。使用者已確認 Windows 手動預覽成功。跨環境自動預覽仍未確認。使用 npm run test:local 在 8791 跑隔離的 Vite 整合測試，35 項 API、EXIF、帳號均通過。Windows 的 Wrangler 開發代理仍會間歇回傳 503。第四階段已用 npm run test:built 在隔離的 Miniflare 直接驗證建置產物，詳見 IMPLEMENTATION_STATUS.md。v0.3.5 已修正橫向日期與時間欄位重疊，正式站六種視窗尺寸驗證通過。
- SQL 和 Drizzle 快照均至 0005，check 通過，generate 無差異，未變更 SQL。

## v0.3.5 發布時的進度

- 本機與 GitHub main 核對時同為 `975fe54754e831ce839921254fe20d773a787f06`。上次確認正式發布為 2026-12-24 v0.3.5。當時 CI 和 Cloudflare 部署均成功。
- 最近完成訪客匯入衝突處理、含原圖的 .tmbackup 備份與還原、行程變更後交通待確認提示、多語足跡定位、東京三日 13 站範本，以及登入、註冊和重設密碼介面調整。Google 註冊限首位擁有者。
- 手機日期與時間重疊已修正。正式站「上野站」編輯表單以 320 至 600 px 共九種寬度驗證，2026-12-24 使用者確認 v0.3.5 正式站 iPhone Safari 橫向複驗通過。上次 CI 的非阻擋 ESLint 檢查有 29 個錯誤、12 個警告，12/23 追蹤檔複測相同。

## 待處理與順序

以 [2026-12-24 期末計畫](docs/local-handoff/Travel-Memory-Semester-Final-Plan.md) 為準。移轉包位於 `docs/local-handoff/Travel-Memory-Migration.zip`，僅供查閱，勿覆蓋新版。此目錄只在本機保存。v0.3.5 已包含部署 paths-ignore 和 CI 帳號測試。以下舊路線圖僅作歷史參考。

1. 階段一已在本機實作受邀 Gmail 註冊。使用者已指定一個測試 Gmail，僅透過本機設定與 Worker Secret 邀請。伺服器私密設定 GOOGLE_SIGNUP_ALLOWLIST 以逗號分隔完整 Gmail，勿寫入 Git。移出名單不撤銷原帳號。未邀請者使用訪客模式。密碼登入保留，密碼首次建帳 API 僅限回環主機的開發及 CI。Resend 仍受測試寄件限制。
2. 執行 npm run test:local 重建隔離狀態，勿在私人 D1 植入測試帳號。預覽使用 node scripts/local-preview.mjs。已唯讀核對 Google Cloud、R2 與用量，詳見 IMPLEMENTATION_STATUS.md。使用者已確認本機外部帳號註冊和重新登入後資料保存正常。正式站須另行註冊並使用測試資料。本機已加入容量、限流及暫存清理。只在上傳或準備還原時清理該帳號逾 7 天、符合備份暫存命名且無照片引用的物件。正式站實機操作由使用者執行。
3. 階段二已完成每日排序、站點回憶與交通待確認串接，沿用手動交通註記與免費 Google Maps 導航。階段三已在本機完成五組範本，從「我的旅行 → 探索旅行範本」或 /demo/tokyo 開啟。第四階段已完成本機功能複驗，使用者已授權同步及部署 v0.4.0。2026-12-26 已依使用者確認改為從出發日計入主要城市，既有範本免重存，不回寫資料庫。執行 `npm run lint -- --max-warnings=0`，0 錯誤、0 警告，59 項單元測試通過。OpenFreeMap 公路編號缺少長度時的警告已修正。重跑時依序執行 npm run test:local 和 npm run test:built，二者共用 8791 連接埠，各自建立隔離資料。`npm run test:built` 亦檢查每個前端 JS 檔（含 Worker）不超過 500 kB。升級 Vinext 或 Vite 後，請用全新與既有快取檢查預載，並在建置版驗證「設定 → 資料管理 → 返回行旅錄」。更新 MapLibre 時需確認套件內的模組路徑並複驗建置版地圖，詳見 IMPLEMENTATION_STATUS.md。核對 v0.4.0 的 CI、Deploy Worker、D1 遷移 0006–0008 和正式站，再完成 iPhone Safari、跨裝置及帳號切換實測。
4. [首爾展示入口](https://travel-memory.uniworld.workers.dev/demo/tokyo?presentation=seoul)預填 2027 年 1 月 5 日至 7 日。一般入口依當天日期計算。已在隔離環境模擬 1 月 6 日並確認自動開啟第 2 天。未改動已另存的範本。

## 原始優先順序與版本規劃

### 第一優先 · v0.3.3 已處理，包含在 v0.3.4

依 Git 歷史及 12/13 合併日誌整理，以下保留原問題作為回歸測試案例。

1. 訪客匯入中斷後再修改日記，重試須保留新內容並處理衝突。
2. 同趟旅行五張各 5 MB 的照片須可完整備份及還原，核對原圖。
3. 中途插入景點後，原路段交通時間不得直接套用至新路段。現行做法為標記待確認。
4. 世界地圖原本只靠 48 個內建城市。以 Tokyo、橫濱核對多語比對、定位與統計，缺座標時須有提示。
5. 東京範本曾有訪客 13 站、登入者 1 站的差異。兩者現共用 13 站，另存時不應額外產生台南足跡。

### 第二優先 · 原檢查的五項缺口

以下保留當時發現的問題，開始開發前逐項核對現行程式與部署狀態，尚未重新驗證的細節均為未確認。

1. 多使用者帳號。檢查首位擁有者限制、其他人註冊及帳號間資料隔離。
2. 站點回憶。確認照片與日記能否綁定特定餐廳或景點，尤其同一天多站的情況。
3. 即時交通。分別查驗路線查詢、選取保存、地圖沿實際路線繪製。正式站 Google Routes 啟用狀態未確認。
4. 相簿效能。檢查縮圖、分頁及大量照片的載入速度。
5. 專題文件。逐一核對報告、交接文件和目前架構，更新舊版說明。

### 第三優先 · 七項功能構想與原建議排程

| 建議版本 | 工作範圍 |
| --- | --- |
| v0.4.0 | 行程規劃、交通與站點回憶。加入行程拖曳排序。 |
| v0.5.0 | 多使用者帳號、相簿效能與資料管理。 |
| v0.6.0 | 旅行記帳（多幣別、實際支出、預算分析）、願望清單（國家、城市、店家）、年度旅行回顧（足跡、照片、旅行天數）。 |
| v0.7.0 | 智慧照片整理（重複偵測、景點辨識、自動分類）、旅伴共同編輯（邀請朋友共排行程）。 |
| 待排期 | 離線行程，無網路時仍可查看已保存的行程。原建議未指定版本。 |

## 工作約定

- 繁中溝通，先本機預覽。只有使用者明確要求同步或跑發布流程才推送。保護正式 D1、R2、使用者資料及密鑰。驗證請用本機資料。
- 保留旅行手帳風格、桌機與手機支援、繁中／簡中／英／日／韓五語及地圖語言連動。足跡記錄去過的國家城市，行程支援每日多站與站間交通。
- 依主版本、功能版本、修正版本分級。CHANGELOG.md 每版一個台北日期，新到舊排序。發布前核對 package.json、鎖檔、測試及建置。發布後分別核對 GitHub SHA、CI、Cloudflare 和正式站實際效果。

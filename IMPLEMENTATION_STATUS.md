# 行旅錄實作狀態

2026-12-23 核對 [v0.3.4 原始碼](https://github.com/ShanksAce/travel-memory/commit/900ee557811c8e6c6410abd0b956540329062b8b)。本機交接變更尚未發布。歷史版本見 CHANGELOG.md 與 Git。

## 現行功能

| 範圍 | 已實作 | 限制 |
|---|---|---|
| 旅前 | 旅行增修、狀態、倒數、清單、每日多站、地址搜尋、新台幣預估費用 | 無拖曳排序及多幣別實支 |
| 交通 | 手填與示範可存，變更相鄰站後標示待確認。Google Maps 外部導航 | 站內 Google Routes 需登入及金鑰，只供查看。地圖虛線表示順序 |
| 旅中 | 原圖、EXIF、GPS、選用 Photon 地區反查、心情日記 | 從站點新增僅預填日期或標題，尚無站點外鍵。相簿延遲載入原圖，無縮圖分頁 |
| 旅後 | 多語足跡、國家摘要、2D／3D 地圖、時間軸、旅程回放、搜尋與統計 | 無座標可待定位。照片不自動算到訪 |
| 體驗 | 桌機及手機、五語、地圖語言連動、三套主題、動效偏好 | 實體 iPhone Safari 尚待驗收 |
| 示範 | /demo/tokyo 預覽東京三日 13 站，另存才建立行程 | 不產生台南旅行或示範足跡 |
| 身分 | 首位擁有者、Session、個人資料及頭貼、Google OAuth、密碼重設、IndexedDB 訪客 | 本機 Google 首次註冊登入通過。正式站 OAuth 與密碼重設寄信尚未驗證。未開放多帳號 |
| 資料 | 訪客匯入衝突檢查、文字 JSON、含原圖 .tmbackup、帳號續傳、訪客本機還原 | 普通 JSON 不可還原。未完成上傳的 R2 物件缺自動清理 |

## 維護

React 19、TypeScript、Vinext、Vite。Workers 以 Zod 驗證輸入，D1 參數化 SQL 查詢並檢查歸屬，R2 存放原圖及頭貼。資料表見 db/schema.ts。以 drizzle/0000 至 0005 的 SQL 為準。Drizzle Kit 快照已按既有 SQL 補至 0005，產生器確認無新增遷移。

[CI #32](https://github.com/ShanksAce/travel-memory/actions/runs/49075224102) 通過 44 項測試、35 項整合檢查、EXIF 與建置。ESLint 非阻擋，追蹤檔有 29 個錯誤和 12 個警告。本機 CI 設定已增列 test:account，待同步後才會在 GitHub 執行。npm run test:local 使用 Vite 及隔離的 D1、R2，已通過 35 項 API 檢查、EXIF 和帳號測試。Wrangler 建置版代理曾在連續請求間回傳 503，仍待另驗。整合及 EXIF 只能用隔離本機資料，會寫入測試報告和樣本。

[部署 #22](https://github.com/ShanksAce/travel-memory/actions/runs/49075224117) 遷移檢查與 Deploy Worker 成功。正式設定、資料一致性與實體裝置仍須另驗。下階段順序見 [交接文件](HANDOFF.md)。

# 更新紀錄

本專案使用 `主版本.功能版本.修正版本` 編號：

- 主版本：大幅改版或資料結構不相容。
- 功能版本：加入新功能，既有功能仍可使用。
- 修正版本：修正錯誤、版面或文字。

## 2026-12-06

- 新增繁體中文、簡體中文、英語、日語與韓語。介面與 2D 地圖會一起切換，預設為繁體中文。
- 修復 2D 地圖啟動時底圖空白的問題，並支援首頁地圖的滾輪縮放。
- 統一主題版型並保留三套配色，移除 3D 地球背景網格。
- 更新 Cloudflare 正式站網址的部署文件。

## [Unreleased]

### 新增

- 新增 Travel Memory 獨立帳號註冊／登入，不再依賴 ChatGPT Sites authentication headers。
- 新增 D1 `users`、`sessions`、`auth_attempts` 資料表與 migration。
- 新增 PBKDF2-SHA-256 密碼雜湊、每帳號獨立 salt、HttpOnly Session Cookie 與登入失敗節流。
- 新增獨立登入／註冊手機版頁面。
- 新增 GitHub Actions CI，檢查 typecheck、lint、domain tests、build、D1/R2 integration 與 EXIF integration。
- 新增 GitHub Actions Cloudflare deployment workflow，預計由 `main` 自動部署 Workers、D1 與 R2。
- 新增 `SECURITY.md` 與 `docs/DEPLOYMENT.md`。

### 變更

- `lib/server.ts` 身分來源改為 Travel Memory 自己的 Session，既有 Trip ownership 驗證維持不變。
- Vite / Vinext 建置移除 ChatGPT Sites hosting plugin 依賴，改用獨立 Cloudflare Workers 設定。
- 新增 `wrangler.jsonc`，正式環境 binding 使用 `DB` 與 `BUCKET`。
- Integration 與 EXIF 測試改以獨立測試帳號登入。
- 舊 `/signin-with-chatgpt` 與 `/signout-with-chatgpt` URL 暫時保留相容 route，導向新的獨立登入／登出流程。
- Cloudflare deployment 改為先查找既有 D1 / R2 資源，再建立缺少的資源並綁定，重跑部署時不再重複建立同名 D1。

### 修正

- 首頁旅行統計數字不再補前導零；例如 0 顯示為 `0`，不再顯示為 `00`。
- 修正 Web Crypto PBKDF2 salt 的 TypeScript `BufferSource` 型別問題。
- 將 PBKDF2 迭代次數調整為 Cloudflare Workers Web Crypto 支援的 100,000 次。
- 第一個擁有者帳號建立後自動關閉註冊，避免公開網址被其他人建立帳號。
- 修正 Cloudflare 首次部署中途建立 D1 後，重新執行 workflow 會因同名資料庫已存在而失敗的問題。
- 修正自動部署在 Worker 上傳後找不到 D1 binding 與 migration 目錄而失敗的問題。

### 文件

- 更新 `README.md`，說明獨立帳號、Cloudflare 部署、CI 與舊 ChatGPT Sites 資料的遷移限制。
- 更新 `IMPLEMENTATION_STATUS.md` 為獨立網站架構現況。

### 維護

- 補強 `.gitignore`，排除額外的私鑰、憑證、credentials、secrets、log 與 build cache 類型。
- Cloudflare API Token 與 Account ID 僅由 GitHub Actions Secrets 提供，不寫入 repository。

## [0.1.0] - 2026-09-20

### 新增

- 私人登入與不同帳號的資料隔離。
- 旅行建立、編輯、刪除與日期狀態分類。
- 世界地圖、地點打卡、城市快速定位與足跡編輯。
- 照片上傳、下載、EXIF 日期及 GPS 解析與手動更正。
- 心情日記、每日行程、交通住宿備忘與花費紀錄。
- 出發倒數、準備清單、完成率與旅行統計。
- 搜尋、JSON 文字資料匯出與示範旅行。

### 驗證

- 通過型別檢查、正式版建置、8 項領域測試、23 項 API 整合測試與 2 項 EXIF 測試。

### 已知限制

- JSON 匯出不包含照片原始檔，目前也沒有完整匯入還原功能。
- GPS 城市判斷使用離線城市中心點，並非全球地址反查。

## 2026-10-03｜行旅錄更新

- 新增旅行時間軸，整合每日行程、足跡、照片與日記，可隱藏空白日期。
- 保留旅行範圍外的照片，點擊照片可使用原有查看與編輯功能。
- 相簿新增待確認篩選：缺少 EXIF 日期、GPS、未辨識城市或日期超出範圍。此篩選是資訊提示，不代表上傳失敗。
- 沿用現有 EXIF 上傳分類，無資料庫結構變更。

- 品牌更名為行旅錄，採用旅行手帳視覺與按鈕互動動畫，修正卡片標籤重疊。
- 新增帳號設定：名稱、密碼、頭貼；點擊頭貼或名稱進入。無照片時顯示名稱首字。
- 修改密碼驗證舊密碼並撤銷所有登入階段；頭貼存於既有私人 R2。
- 驗證：型別檢查、建置、11 項單元測試、27 項整合檢查、EXIF 與帳號測試。

## 2026-10-12｜外觀設定與訪客模式

- 新增四種主題、動畫開關與設定分類（外觀、個人資料、帳號安全、資料管理）。
- 加入 iOS 風格回彈、彈窗與手機底部面板。
- 訪客模式使用 IndexedDB 儲存旅行與照片，支援含照片備份及登入後手動匯入。
- 外觀偏好以瀏覽器 Cookie 保存；訪客資料限目前瀏覽器。
- 登入失敗等待限制保留；忘記密碼寄信功能仍未實作。

## 2026-11-08｜每日行程與交通方案

- 新增按日查看的多站行程、地圖與清單聯動、站點搜尋及交通側欄。
- 足跡聚焦到訪日期、國家與城市；行程保留個別店家與景點。
- 提供東京三日示範、四種交通方式，以及可儲存的示範方案和交通註記。
- 更新四套配色，密碼欄位新增顯示／隱藏。
- 正式即時路線需另外設定 Google Routes API 金鑰；現有 Google Maps 導航可用。

## 2026-11-21｜世界地圖與旅程回放

- 首頁可切換原有 2D 地圖與 3D 衛星地球。3D 地球支援拖曳、滾輪縮放與到訪城市標記。
- 旅行詳情新增旅程回放。開場拉近目的地，接著依日播放站點，顯示當天的照片與日記，可跳回當日行程。
- 東京三日範本可免登入試用回放。地球貼圖使用 NASA Blue Marble，備用陸地輪廓使用 Natural Earth。

## 2026-11-22｜帳號復原、備份與足跡

- 新增忘記密碼與 Google 登入串接，支援透過已驗證的 Gmail 直接建立第一個擁有者帳號。正式站待填入外部服務設定。
- 新增登入帳號的旅行資料與照片備份，支援按旅行備份及新增副本還原。
- 照片可選用約略 GPS 反查國家和地區，保留離線城市建議與手動修正。
- 首頁新增國家足跡總覽與相關旅行、照片、日記入口。

## 2026-11-26｜旅行手記與展廳白

- 新增「旅行手記」作為預設主題，以暖紙色、中文襯線標題、苔綠操作按鈕和淡格線呈現世界足跡。
- 改用頂部導覽，統一旅行收藏、相簿、時間軸、設定和登入頁的版面。照片搭配圖說，時間軸依日期呈現站點、照片與日記。
- 保留「展廳白」及其他主題，並沿用已儲存的外觀偏好。

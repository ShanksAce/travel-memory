# 行旅錄（Travel Memory）開發指引

適用於本儲存庫。以繁體中文溝通，依使用者最新指示調整工作範圍。自行處理一般實作細節，遇到會影響資料、權限或發布範圍的歧義再確認。

每次新任務先讀專案內的 `docs/local-handoff/Travel-Memory-Handoff.md` 與 `docs/local-handoff/Travel-Memory-Semester-Final-Plan.md`，再讀本庫 HANDOFF.md。僅有 GitHub 副本時先查專案來源或移轉包 START_HERE.md，缺件須明示。以最新使用者指示和實際程式為準。收尾只在本機整理，未收到明確同步指令不得推送或部署。若需 High 先提醒使用者。

## 開始工作與跨電腦接手

- 先看 `git status -sb`、最近提交和未提交差異。核對 origin 指向 `ShanksAce/travel-memory`，連線可用時執行 `git fetch origin`，再用 `git rev-list --left-right --count HEAD...origin/main` 判讀本機領先、落後筆數。無法取得遠端時標明「遠端進度未確認」。
- 本機在 main、工作樹乾淨且只落後時，開發前可用 `git merge --ff-only origin/main` 更新。若有分歧或未提交工作，先保留並檢查衝突。勿強制推送、重設或覆蓋他人修改。其他電腦尚未推送的內容無法由 GitHub 取得。
- 依任務查閱 `README.md`、`IMPLEMENTATION_STATUS.md`、`CHANGELOG.md` 和相關原始碼。以程式與實測為準，無法證實的項目標記「未確認」。上層專案的 `sources/` 僅供查閱。
- 複雜任務可在環境允許時分派獨立的開發、測試或審查工作。劃分檔案責任，整合後統一驗證。

## 開發與本機驗收

- 預設先做本機預覽，提供可開啟的網址與操作路徑，等使用者要求同步或發布後再推送。單說「繼續」沿用當前任務範圍。
- 依 `package.json` 使用相容的 Node.js 版本。新環境以 `npm ci` 安裝依賴，執行 `npm run db:local` 準備本機 D1，再執行 `npm run dev -- --hostname 127.0.0.1`。確認實際連接埠與頁面可用。
- 程式變更後執行相關測試。發布前執行 `npm run typecheck`、`npm run lint`、`npm test` 和 `npm run build`。依 `.github/workflows/ci.yml` 啟動本機服務後執行 `npm run test:integration`、`npm run test:exif`。區分既有 lint 問題和新增錯誤。純文件改動可只驗證內容和 Git 差異。
- UI 改動實測桌面及手機寬度，檢查操作、文字截斷、重疊和橫向溢出。日期時間表單至少涵蓋窄螢幕與並排狀態。清楚區分模擬尺寸與實機測試。
- 保持旅行手帳風格、主題和減少動態效果偏好。文案涵蓋繁中、簡中、英文、日文、韓文，依語境自然表達。地圖語言跟隨介面。足跡記錄造訪日期及國家城市，行程保留每日多站與站間交通。
- 涉及帳號、訪客匯入、照片或備份時，在隔離的本機資料中驗證權限、失敗重試及原資料保留。不得用正式資料做寫入測試。

## 同步與正式發布

1. 使用者說「跑流程」或「同步」且指向已確認的待發布版本時，執行完整發布。若只要求拉取、備份或只同步 GitHub，遵守指定範圍。先核對遠端部署規則。規則尚在本機時，main 的任何推送都可能發布。規則生效後，若所有變更都在根目錄的 `*.md` 或 `docs/**`，只跑 CI，略過 Cloudflare 部署及正式站驗證。含其他檔案的推送仍會觸發部署，僅備份這類變更時使用不觸發部署的分支。
2. 依 `主版本.功能版本.修正版本` 編號。大改版或資料不相容升主版本，相容新功能升功能版本，修錯、版面或文字升修正版本。同步更新 `package.json` 與 `package-lock.json`。純文件變更通常不升版。
3. `CHANGELOG.md` 採台北日期，最新發布置頂，同日較新版本在前。每次發布用一個版本和日期，合併該次變更，除非使用者指定，保留已發布歷史。功能狀態改變時更新交接文件。
4. 再次核對遠端進度、工作流程、待套用的 D1 遷移及 `.gitignore`。僅暫存本次檔案，檢查 `git diff --cached` 和 `git diff --cached --check`。禁止提交環境檔、金鑰、密碼、OAuth 憑證、私人照片、備份、快取及建置產物。不得擅自刪除或覆寫正式資料。
5. 驗證通過後提交並正常推送。核對 GitHub main 的 SHA，追蹤同一提交的 CI 和 Deploy to Cloudflare，確認 Deploy Worker 步驟實際成功。若失敗先查明原因，避免重複部署。
6. 在 [正式網站](https://travel-memory.uniworld.workers.dev/) 唯讀檢查本次改動。回報版本、提交連結、測試與部署結果、未驗證部分。分別說明本機完成、GitHub 同步與正式上線狀態。

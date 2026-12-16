# 兒童主日課程表 2.0

1. 先備份原 Git 專案。將本 ZIP 解壓縮，把內容放入 Git repository 根目錄並提交。
2. Netlify 原站連結該 Git repository；設定 publish directory 為 `public`、functions directory 為 `netlify/functions`（`netlify.toml` 已設定），不需要 build command。
3. 正式 Netlify site 設定 `ADMIN_PASSWORD` 與 `SERVANT_PASSWORD`，使用不同且至少 16 字元的隨機密碼，Functions scope。測試站只需設定 `SCHEDULE_ENV=testing` 與至少 16 字元的 `TEST_PASSWORD`；不要放在 Git 或前端。正式站勿設定 `SCHEDULE_ENV=testing`。
4. 開啟 `/admin.html`，編輯日期、套用草稿、輸入密碼、儲存。重新載入前台確認。
5. 初始資料來自原始 JSON，原資料有 44 日期但每列 45 格；最後一格與既有 116/03/07 配搭一致，因此補上該日期，保留 45 筆。原最後更新時間損壞，設為空，首次儲存會更新。
6. 權限分為管理者、服事者、測試人員與一般檢視者：管理者可管理課程、活動標籤及輪替名單；服事者可新增、修改及刪除課程，但不能管理標籤與輪替名單；測試人員使用獨立的 `course-schedule-test` Blob store，不能發布正式區。在獨立測試站設定 `SCHEDULE_ENV=testing` 後，測試站首頁也會讀取這份測試課表；一般檢視者在首頁唯讀查看課表。各角色使用共用密碼，並非個別帳號。公開課程表仍公開原有服事者名單。JSON 備份為人工備份，尚無匯入介面。
7. 雲端使用 site-wide Blob store；重新部署不會覆寫已儲存資料。衝突時先下載草稿再重新載入。請勿刪除 Blob store。正式使用前請在 Netlify 測試部署及確認用量方案。
8. 後台以側邊欄切換「課程表管理」、「活動標籤管理」及「服事輪替名單管理」，預設顯示當月課程清單。標籤可改名及選色；學齡前與學齡各有固定七組，可編輯組名與服事內容。新增課程會偵測最近一筆課程所屬組別，預設順延至下一組；前台可依輪替名單中的服事者篩選課程。
9. 依台灣日期，已過去的課程不可編輯或刪除；可用「複製新增」保留原內容，再指定新的未來日期。雲端 API 也會拒絕修改或刪除過去課程。前台預設列表會動態顯示今天起 14 天內尚未舉行的活動，活動日期過後即從列表隱藏；使用篩選條件時仍可查閱符合範圍的課程。
10. 本機測試可先執行 `npm install`，在 PowerShell 設定 `$env:TEST_PASSWORD = "至少16字元的隔離測試密碼"` 與 `$env:SCHEDULE_ENV = "testing"`，再執行 `npx netlify-cli dev`；開啟 `http://localhost:8888/admin.html` 測試後台，開啟 `http://localhost:8888/` 查看測試課表。
11. 管理者可在後台維護幼兒／學齡課程連結及故事、詩歌、經節教材；新增或編輯課程時可指定教材，前台課程詳情會顯示教材內容。課程清單的「順延一週」會將所選日期起的課程整體延後七天，空出的日期可再新增活動。服事輪替名單可分欄編輯分區與人名；上述管理項目僅管理者可儲存。
12. 建立獨立測試站時，從同一 Git repository 建立第二個 Netlify site，建議連結測試分支；`netlify.toml` 已設定 publish 與 functions 目錄。只在測試站設定 `SCHEDULE_ENV=testing` 與 `TEST_PASSWORD`（Functions scope），不需要設定管理者或服事者密碼；不要在正式站設定測試模式。測試站有自己的 site-wide Blob 空間，不會共用正式站課表；測試角色儲存後可在測試站首頁查看。為節省 credits，可關閉測試分支自動部署，需要測試時再手動部署。

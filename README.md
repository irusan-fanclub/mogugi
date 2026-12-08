# MOGUGI

Mabinogi 傷害統計工具(Taiwan region)。fork 自 prilus/dilmatulgi。

Mabinogi damage meter for the Taiwan region. Go backend + Vue frontend, forked from prilus/dilmatulgi.

## 開發

- `.\build.ps1`：建置 `bin\mogugi.exe`。
- `.\run.ps1`：從終端機執行 `bin\mogugi.exe`，可用 Ctrl+C 關閉。
  直接輸入 `.\bin\mogugi.exe` 時，PowerShell 不會等待這個 GUI 程式，Ctrl+C 會被 PowerShell 自己吃掉，程式收不到。
- `.\dev-run.ps1`：以 `go run` 執行（同樣可用 Ctrl+C 關閉）。
- `.\release.ps1`：打包發布版到 `dist\`，流程見 `docs/release-notes-guide.md`。
- `tools/`：`build-icons.ps1`（產生 exe 圖示與 favicon）、`r2-upload.py`（手動上傳 CDN 鏡像）。

## 貢獻資料（出貨紀錄）

「遊戲訊息」分頁左下角的「貢獻資料」開關，預設關閉，設定存在 `mogugi-config.toml` 的 `contributeDrops`。

- 開啟後，mogugi 會把收到的全服上廣（副本掉寶、轉蛋、製作、開箱）送到魔古工坊的[出貨紀錄](https://mabinogi.elden-mogu.com/drops/)。
- 只送 0x526D 第 2 類、符合這四種句型的上廣原文；不送聊天、密語、隊伍、公會訊息，也不送玩家廣播。網頁上名字只顯示第一個字。
- 關閉時不連網；從開改關會立刻丟掉還沒送出的資料。重播錄製檔時不上傳。
- 伺服器（娜歐／貝婷／愛麗沙）由遊戲連線的 IP 判斷，判斷不出來就不送。
- 本機測試：在 MoguWorkshop 跑 `npx wrangler dev --local --port 8787 --var MOGUGI_PUBKEY_HEX:<測試公鑰>`，
  再執行 `MOGUGI_DROPS_IT=1 go test ./internal/app -run DropsLocalWorker`。上傳網址寫死在程式裡，測試只打本機。

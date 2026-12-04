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

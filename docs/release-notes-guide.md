# Release note 撰寫準則（給 agent）

MOGUGI 的 release note 是寫給**一般玩家**看的，不是給開發者。使用者反覆要求「簡單、看得懂」。發布前一定要先把草稿給使用者看過再送出。

## 讀者是誰

- 玩瑪奇（Mabinogi，台服）、會用這個傷害計量器的一般玩家。
- 他們**不懂也不想知道**：封包 opcode、欄位型別、函式／檔案名稱、entity id、race id、commit sha、TDD、重構。
- 他們**想知道**：這版對我有什麼差別？哪個數字以前是錯的、現在對了？有沒有我該注意的地方？

## 格式

```
# MOGUGI vX.Y.Z

### <emoji> <分類標題>
- <一條具體、使用者看得到的改變>
- <...>

### <emoji> <另一個分類>
- <...>
```

- 標題固定 `# MOGUGI vX.Y.Z`。
- 用 emoji 開頭的分類標題把改動分組（例：🎭 人偶傷害、🎒 物品索引、🗺️ 副本偵測、🔐 啟用系統、📡 即時捕捉、📦 遊戲資料更新、🐛 修正）。
- 每條一個 bullet，講一件使用者感受得到的事。
- 一律**繁體中文**。

## 寫法

**要：**
- 用玩家的語言描述現象與結果。
  - 好：「人偶打出的傷害現在會算進主人的輸出，之前完全沒有被計算。」
  - 壞：「透過 0x9025 封包將 marionette entity 綁定到 summoner。」
- 不要寫「實測」「測試」的字眼或測到的百分比數字（使用者不想看到）。要傳達嚴重程度就用文字描述（例：「大量傷害」「經常」），不要引用實測比例。
- 該版若有**已知限制**且會影響使用者，用一兩句誠實寫出來。
  - 「若人偶在你看到它之前就已召喚出來，該人偶的傷害仍無法對應到主人。」
- 分類順序：最重要、影響最大的放最前面。
- 保持精簡。整份能一眼看完最好。

**不要：**
- 不要出現技術內部名詞：opcode、封包、entity/race id、type 318、函式/檔名、commit、reattribute、placeholder…（要講也要翻成玩家聽得懂的話）。
- 不要寫實作細節與過程（「用 TDD」「重構了 X」「回測三份錄製」屬於 commit message，不是 release note）。
- 不要放 emoji 以外的裝飾；不要長篇大論。
- 不要把 bugfix 寫得像沒事發生 —— 若某數字以前是錯的，直說。

## 版號

- 遵守 semver，且**不可低於已發布的最新版**。開 release 前先 `git tag --sort=-v:refname | head` 或 `gh release list` 確認目前最新版。
- 純修正 → patch（0.4.0 → 0.4.1）。新功能／行為明顯改變 → minor（0.4.x → 0.5.0）。
- 使用者若口頭給了一個會造成倒退的版號（例如目前已 0.4.0 卻說要 0.3.1），先提醒再依其決定。

## 發布流程（參考）

1. `release.ps1` 產生 `dist/mogugi_<version>.zip`（內含 exe 與 `gamedata/` 資料夾）與簽好章的 `dist/update.json`（見下方「自動更新」）。
2. **先把 release note 草稿貼給使用者確認。**
3. `git tag vX.Y.Z` → `git push github master` → `git push github vX.Y.Z`。
4. `gh release create vX.Y.Z <zip> dist/update.json --title "vX.Y.Z" --notes-file <note>`。
5. GitHub release published 會觸發 Discord 公告 workflow（`discord-release.yml`），由 supermogugi bot 發到社群（每個版本只發一次）。
   - 同一個 workflow 會把 zip 鏡像到 `cdn.elden-mogu.com/mogugi/<tag>/`（只有版本號路徑，不提供 latest），公告給的是鏡像連結，
     GitHub release 當備用（GitHub 附件從台灣抓很慢）。
   - 公告不附檔，只放下載連結。
   - 發布後編輯 GitHub release（標題或內文），Discord 上的公告會跟著更新，不會再通知一次。
6. 需要手動補傳鏡像時用 `python tools/r2-upload.py release <version>`（見該檔開頭的說明）。

## 自動更新

程式啟動後會讀 `cdn.elden-mogu.com/mogugi/update.json`，有新版就提示玩家更新。這個檔案由本機簽章、CI 驗證後才上線。

**release note 檔**
- `release.ps1` 需要一份 note 檔，預設是 `dist/notes-<version>.md`，也可用 `-Notes <路徑>` 指定。內容就是發布用的 release note（格式見上），同一份會顯示在玩家的更新提示裡。
- 找不到這個檔時，腳本會在建置前就停下並說明該怎麼寫，不會做到一半才失敗。

**第一個帶自動更新的版本**
- v0.6.x 沒有自動更新功能，所以第一個帶自動更新的版本，公告一定要明講：v0.6.x 的玩家要自己下載 zip、手動更新一次。
- 之後的版本都會由 mogugi 自己提示並更新，不用再手動下載。
- 公告也要提醒：解壓縮時要把整個 zip 都解開，並讓 `gamedata/` 資料夾和 exe 放在同一個資料夾裡，只複製 exe 的話，遊戲資料會缺少。

**遊戲資料更新**
- 遊戲資料不會單獨發布。資料有變動時，一樣升一個 patch 版本，走 `release.ps1`，以正常的 `vX.Y.Z` release 發布，附 zip 與 `dist/update.json`，也會發 Discord 公告。
- 公告內文要明講這次有遊戲資料更新，例如「遊戲資料更新至 <source>」。
- 玩家端只會下載內容有變動的資料檔。
- 換新的遊戲版本時，稱號與才能名稱要另外重新產生：`node front/scripts/gen-character-info.mjs <解包的 data 資料夾>`，再 commit `front/src/lib/characterInfo.gen.ts`。漏了這步，新稱號只會顯示編號。

**CI 會檢查什麼**（`discord-release.yml` 的 `publish-update`，只在正式 release 發布後執行）
- `update.json` 的簽章正確，且 zip 裡每個檔案的大小與 sha256 都和它寫的一致。
- 不會倒退：程式版本不得低於線上版本，資料的 `buildVersion` 不得低於線上版本。
- 檔案先上傳到 CDN（版本號路徑，永久快取），再從 CDN 讀回來比對 sha256。
- 全部檔案都對了之後才換掉 `mogugi/update.json`，換完會清快取並再讀回確認。任何一步失敗，線上的 `update.json` 都維持原樣，玩家不會看到壞掉的更新；失敗時會通知維運頻道。
- 第一次發布（線上還沒有 `update.json`）會略過「不倒退」的比對，之後一律比對。

**簽章金鑰 `update-sign.key`**
- 放在 repo 根目錄，只有一行私鑰，已被 git 忽略；它只留在本機，不放進 CI、GitHub 或 supermogugi。
- 一定要另外備份（例如密碼管理員，加上離線備份一份），不要只留一份在這台電腦上。
- 遺失就無法再簽出玩家程式信任的 `update.json`：必須換一把新金鑰、把新的公鑰寫進程式、發一個新版，而且**每位玩家要手動重新安裝一次**才能繼續收到自動更新。
- 遺失後的復原步驟：
  1. 產生一把新的 Ed25519 金鑰，存成新的 `update-sign.key`，並備份。
  2. 把新的公鑰 commit 進 `lib/update/pubkey.go`。
  3. 刪除 R2 上的 `mogugi/update.json`，讓 CI 的 `--live` 驗證走「第一次發布」的路徑（舊簽章與新金鑰對不上，不刪會被擋下）。
  4. 發一個新版。發布後，每位玩家都要手動下載安裝一次，之後才恢復自動更新。

## 範本（v0.4.0，符合本準則）

```
# MOGUGI v0.4.0

### 🎭 人偶傷害(修正)
- 人偶打出的傷害現在會算進主人的輸出，之前完全沒有被計算。
- 人偶傷害視為玩家本人的輸出，DPS 圖表也會一起計入。
- 若人偶在你看到它之前就已召喚出來，該人偶的傷害仍無法對應到主人。

### 🧹 物品索引
- 人偶、召喚物不再產生多餘的資料。

### 📦 遊戲資料更新
- 更新至 tw v159，新的人偶技能名稱皆可正常顯示。
```

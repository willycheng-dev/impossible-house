# The Impossible House｜不可能的房子

一間從外面看很小的房子，裡面卻是一座大廳。這是一款第一人稱、單人、可離線的空間解謎遊戲：所有的門都是真的開口——看得穿、走得過、東西也帶得過去——沒有黑幕、沒有切換畫面。全程約 15–25 分鐘，共六章。

A small house with an impossible interior: a calm first-person spatial puzzle for desktop and mobile browsers. Every door is a real opening you can see through, walk through and carry things through. English by default, 繁體中文 one tap away.

## 六個章節

| | 章節 | 學到什麼 |
|---|---|---|
| 1 | Larger Within／門內之外 | 小屋的門後是一座大廳；走進去、再走回來，空間是連續的 |
| 2 | A Different Return／右轉之後 | 一條只有右轉的走廊，卻把你送上同一座大廳的二樓迴廊 |
| 3 | The Same Room／同一個房間 | 兩扇門通往同一個房間；唯一的方盒從哪邊看都是同一個 |
| 4 | One Door, Two Destinations／門的記憶 | 一個旋鈕讓同一扇門改通往不同的房間 |
| 5 | Fold a Path／折出一條路 | 兩個旋鈕、三個房間、一片玻璃：把方盒送到基座再走出去 |
| 6 | Home Again／回到小屋 | 把大廳最後一扇門接回庭院，走回家 |

## 操作

| | 桌面 | 手機／平板 |
|---|---|---|
| 移動 | `W` `A` `S` `D`／方向鍵 | 螢幕左側拖曳（浮動搖桿） |
| 觀看 | 滑鼠（點畫面鎖定游標；不支援鎖定時按住拖曳） | 螢幕右側拖曳 |
| 互動（拿／放／旋鈕） | `E`（或 `F`、空白鍵、Enter） | 右下角互動鈕 |
| 提示（三段，依目前狀態） | `H` 或右上角燈泡 | 右上角燈泡 |
| 暫停／設定 | `Esc` 或 `P` | 右上角暫停鈕 |

暫停選單：繼續、提示、重置本章、把方盒送回台座、章節選擇（已完成的章節可重玩）、回到首頁、從頭開始；設定內有語言（English／繁體中文）、畫質（Auto／Balanced／Low）、音量／靜音、靈敏度、反轉 Y 軸、左手模式、減少晃動、全螢幕。`F3` 開關診斷畫面。進度自動存在本機瀏覽器。直向手機可以玩，橫向視野較好。

## 執行

需要 Node.js 22 以上。

```bash
npm ci
```

```bash
npm run dev
```

開發伺服器（預設 <http://localhost:5173/>）。正式版：

```bash
npm run build
```

```bash
npm run preview
```

預覽在 <http://127.0.0.1:4173/>。`dist/` 是純靜態檔案：程式（HTML、JS、CSS，約 1 MB）加上 `art/` 美術資源。所有路徑都是相對路徑，可以直接放在任何靜態主機的根目錄或子路徑下，不需要後端。美術資源會依房間串流下載（庭院與大廳先載入，其餘依章節順序）；全部載入後不再發出任何請求。下載量見 [`docs/art/QUALITY_REPORT.md`](docs/art/QUALITY_REPORT.md)。

## 美術資源

模型、PBR 貼圖、HDRI 與天空全部來自 [Poly Haven](https://polyhaven.com)（CC0），由 `tools/art/` 的流程轉成三層 LOD 的 Meshopt GLB 與 KTX2 貼圖，放在 `public/art/`；手機與 Low 畫質使用另一組精簡檔（沒有 LOD0、貼圖 512 px）。房屋、門、家具與機關則由 `src/render/geo.ts` 的建模工具（倒角、掃掠線腳、車削、管件）依關卡資料生成。碰撞與關卡資料不因美術而改變，由 `tests/collision-lock.test.ts` 鎖定。

| 文件 | 內容 |
|---|---|
| [`docs/ASSET_MANIFEST.md`](docs/ASSET_MANIFEST.md) | 每項資產的來源、作者、授權、用途、三角面數、材質數、貼圖解析度、檔案大小與 LOD 設定 |
| [`docs/art/BACKLOG.md`](docs/art/BACKLOG.md) | 升級前的盤點、每項的處理方式與尚未完成的項目 |
| [`docs/art/QUALITY_REPORT.md`](docs/art/QUALITY_REPORT.md) | 前後對照、資產展示（正常／中性光／灰模／線框）、自評分數、效能量測、已知限制 |
| [`tools/art/README.md`](tools/art/README.md) | 資產流程與重建方式 |

重建美術資源（需要 Python 3 與網路，可連到 `api.polyhaven.com`、`dl.polyhaven.org`；已建好的檔案都在版本庫內，一般不需要重建）：

```bash
pip3 install bpy scipy pillow numpy
```

```bash
npm run art:fetch
```

```bash
npm run art:build
```

## 測試與驗證

```bash
npm test
```

單元測試（Vitest）：門的座標轉換、穿越、持物、配對切換、存檔、第五章無死路搜尋，以及無畫面的完整六章通關。

以下指令會用真正的瀏覽器（Playwright 的 Chromium）玩 `npm run preview` 提供的正式版，所以要先 `npm run build` 並讓 `npm run preview` 在另一個終端機執行：

| 指令 | 內容 |
|---|---|
| `npm run e2e` | 鍵盤＋滑鼠從首頁玩到結尾，再檢查重新載入、章節重玩、從頭開始 |
| `npm run e2e:touch` | 同一條路線，改用多點觸控（844×390） |
| `npm run e2e:recovery` | 第五章故意走錯，確認提示正確、能用正常操作救回來 |
| `npm run e2e:ui` | 語言、暫停、設定、提示、存檔損毀／舊版／無法儲存、無 WebGL2、context lost、子路徑部署 |
| `npm run e2e:layout` | 1440×900、1280×720、844×390、390×844 × 兩種語言的版面檢查 |
| `npm run e2e:evidence` | Balanced 畫質通關並輸出 `docs/evidence/desktop/` 的截圖與量測 |

這些腳本只送出真實的鍵盤、滑鼠與觸控事件；`?bridge=1` 提供的 `window.__ih` 只能讀取狀態，不能移動玩家或修改進度。`?profile=名稱` 會使用獨立的存檔，不會碰到你自己的進度。

實際驗證結果、效能量測條件與尚未驗證的環境見 [`docs/VERIFICATION.md`](docs/VERIFICATION.md)；截圖與短片在 [`docs/evidence/`](docs/evidence/)。

## 支援範圍

- 需要 WebGL2（近幾年的 Chrome、Edge、Firefox、Safari 15+）。不支援時會顯示說明，而不是空白畫面。
- 已在無頭 Chromium（軟體繪圖）上完整驗證；**實體手機 GPU、Safari／Firefox、真實滑鼠的 Pointer Lock 手感尚未實測**，詳見驗證文件。
- 畫質 Low 會關閉陰影與環境光貼圖、只用底色貼圖、改用較粗的模型層級並降低解析度，但仍保留兩層門中門。

## 專案結構

```
src/core      模擬：座標與門的轉換、玩家、持物、配對切換、章節、存檔（不依賴瀏覽器）
src/levels    關卡資料（房間、門、旋鈕、方盒、基座）
src/render    Three.js：房間網格、建模工具、材質、資產載入與 LOD、模板緩衝的門中門繪製、畫質
src/input     鍵盤／滑鼠／觸控
src/ui        HUD、選單、提示、雙語字串
src/audio     Web Audio 合成音效
src/diag      F3 診斷畫面與唯讀測試橋
tests         Vitest
e2e           真實瀏覽器腳本（與單元測試共用同一個機器人與路線）
tools/art     美術資產流程（下載、Blender LOD、KTX2、Meshopt、清單）
public/art    轉換後的模型、貼圖、HDRI 與資產清單 manifest.json
docs          規格、決策、驗證、執行狀態、證據
```

設計決策見 [`docs/DECISIONS.md`](docs/DECISIONS.md)，授權見 [`CREDITS.md`](CREDITS.md)。

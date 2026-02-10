# 素材圖庫（SVG）

此目錄包含遊戲用的 SVG 素材（由 `game.js` 內的 `svgDataUri(...)` 自動抽出）。

## 檔案

- `manifest.json`: 所有素材 key → 檔名的清單
- `gallery.html`: 素材預覽頁（會讀取 `manifest.json`）
- `*.svg`: 各素材圖檔

## 如何預覽

在專案根目錄啟動本機伺服器：

```bash
cd /Users/legochen/game
python3 -m http.server 5173
```

然後打開：

- `http://localhost:5173/assets/gallery.html`

## 之後要怎麼改造型

你可以直接修改 `assets/*.svg`，再把 `game.js` 的 `ASSETS` 改成讀取這些檔案路徑（或我也可以幫你把程式改成自動讀圖庫）。




# 變更記錄

格式參考 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)，版本號採用[語意化版本](https://semver.org/lang/zh-TW/)。

## [1.0.0] - 2026-12-07

### 新增
- Windows 原生桌面介面：底板、穿孔、單面／雙面、文字圖層與畫布拖曳編輯。
- 視窗標題列顯示版本號。
- 程式資料夾內的 `data/` 存放自動暫存與預設專案；第一次開啟時載入「你好」範例。
- 匯出拓竹工作室專案格式 3MF，內含 Bambu Lab X2D、0.4 mm 噴頭、0.20mm Standard 預設設定，並依顏色配置耗材槽。
- 鑰匙圈物件預設使用 Arachne 牆生成器；文字曲線依 0.005 mm 誤差自適應細分。
- 打包腳本輸出可直接執行的 zip 與 SHA-256 雜湊檔。

### 變更
- 介面改為中性暖灰配色、炭灰切割墊畫布。
- 儲存庫改為 GitHub 慣用目錄結構（`docs/`、`scripts/`、`tests/`）。

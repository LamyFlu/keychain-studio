# 鑰匙圈工作室 Keychain Studio

Windows 原生桌面程式，用來設計單面或雙面的文字鑰匙圈，並匯出拓竹工作室（Bambu Studio）相容的多色 3MF 專案。所有資料都留在本機，不需要帳號，也不連網。

![鑰匙圈工作室畫面：紅色圓角底板上的「你好」凸字鑰匙圈](docs/images/screenshot.png)

範例專案：[examples/keychain-hello.json](examples/keychain-hello.json)，可在程式中用「開啟」載入。

## 下載與執行

1. 到 Releases 下載 `KeychainStudio-v<版本>-win-x64.zip`，可用同名 `.sha256` 檔核對雜湊。
2. 解壓後執行資料夾內的 `KeychainStudio.exe`。Node.js 執行環境已隨附在 `runtime/`，不需另外安裝。
3. 第一次開啟會載入「你好」範例；編輯內容自動暫存在資料夾內的 `data/autosave.json`，刪除它即可回到預設專案。

操作說明見 [docs/KEYCHAIN-DESKTOP.md](docs/KEYCHAIN-DESKTOP.md)。

## 功能

- 底板形狀（橢圓、矩形、圓角矩形）、穿孔、單面凸字／嵌字或雙面。
- 依正反面管理多個文字圖層，可拖曳移動、縮放，並自動補強過細的筆畫。
- 匯出拓竹工作室專案格式 3MF，預設 Bambu Lab X2D、0.4 mm 噴頭、0.20mm Standard，並依顏色配置耗材槽。

## 目錄結構

```
.github/workflows/  CI 檢查
assets/             圖示
docs/               使用說明與其他文件
examples/           範例專案
scripts/            啟動與打包腳本
src/                Rust 原始碼（desktop/ 為桌面程式介面）
tests/              回歸測試（Playwright、Python）
web/keychain/       幾何引擎、字型與相依套件（桌面版以 Node 執行）
```

## 從原始碼建置

需要 Rust（Windows GNU 工具鏈）與 Node.js 24 以上。在儲存庫根目錄執行：

```powershell
./scripts/package-desktop.ps1 -NodePath <node.exe 路徑>
```

產生 `dist/KeychainStudio-v<版本>/` 與 `dist/KeychainStudio-v<版本>-win-x64.zip`。

## 版本

版本號只維護在 `Cargo.toml` 的 `version`，會顯示在視窗標題列，也用於打包檔名。採用 [語意化版本](https://semver.org/lang/zh-TW/)；變更記錄見 [CHANGELOG.md](CHANGELOG.md)。

## 授權

字型與第三方套件的授權檔隨附於 `web/keychain/fonts` 與 `web/keychain/vendor`。

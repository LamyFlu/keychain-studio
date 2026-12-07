# Block Studio

跨平台積木式建模程式的第一個可運作原型。Rust 負責檔案與幾何，Three.js 負責本機瀏覽器介面。所有資料留在本機，不需要帳號；前端依賴已隨專案保存，執行時不載入 CDN。

## 啟動

安裝 [Rust](https://rustup.rs)，在此目錄執行 `cargo run -- serve`，再開啟 http://127.0.0.1:4318 。Windows 可執行 `./scripts/start.ps1`。首次編譯需要網路下載 Rust 套件。預設將專案寫入目前目錄的 `projects/`；可用 `BLOCK_STUDIO_PROJECTS` 指定其他目錄。

Windows GNU linker 可能無法處理中文建置路徑；`scripts/start.ps1` 已將編譯輸出改到 LocalAppData。macOS/Linux 使用各平台的 Rust toolchain；尚未在這兩個平台實機驗證。

## 已實作

- 啟動專案清單、新建、開啟、儲存、JSON 匯入/下載。
- 方塊、圓柱、球、圓錐；選取、移動/旋轉/縮放控制軸、尺寸輸入、複製、刪除、貼齊工作台。
- 復原/重做；W/E/R 切換操作、F 聚焦、Ctrl+S 儲存、Ctrl+D 複製、Delete 刪除。
- 每個零件指定耗材色槽，共用色槽顏色可修改。預設 4 色；JSON 支援最多 16 色。
- 匯出標準 3MF 基礎材質與組件，附 Bambu/Orca 零件 `extruder` metadata 和耗材色表。
- 匯出時依弦高誤差自適應細分曲面，合併重複頂點、移除退化面；保留各色實體。

左鍵選取物件或拖曳控制軸；背景左鍵平移，右鍵旋轉視角，滾輪縮放。位置是物件中心，以 Z 為高度，尺寸以 mm 表示。旋轉依序套用世界 X、Y、Z 軸。

## AI 代理介面

`examples/two-color.block.json` 是可直接編輯的範例。JSON 是唯一專案來源；沒有不透明的網格或資料庫。ID 穩定、不因排序改變；`filament` 是 palette 的 **0 起算**索引。未知欄位與不合法資料會被拒絕，避免悄悄丟棄資料。

```sh
cargo run -- validate examples/two-color.block.json
cargo run -- export examples/two-color.block.json two-color.3mf
cargo test
```

AI 編輯磁碟檔案後需重新開啟專案；目前介面沒有偵測外部修改或合併衝突。請先在介面儲存，再交給代理修改。

## 目前限制

這是垂直切片原型，尚未達到完整中型 CAD 程式的成熟度。尚無布林聯集/挖洞、對齊、群組、文字、倒角/圓角、STL/3MF 匯入、表面繪色。重疊零件未解決材質優先順序，應在切片器中檢查。

3MF 採用 Bambu 相容格式：其匯入器需要 `Application` 的 `BambuStudio-` 前綴，才會依原生專案方式處理耗材設定；另以 `BlockStudio:Generator` 記錄真正產生器。每個 part 明確寫入 1 起算的 extruder，專案色表維持原始色槽順序，並附列印盤實例。組件在匯出時平移到正座標的工作區，保持相對位置。

匯出不包含機型設定、機器 G-code、AMS 綁定，也不連線印表機。「開啟專案」可能載入檔案內的本機專案耗材預設，並出現自定義預設提醒；請選好適用機型與材料後再自行切片。若要沿用現有切片專案，可嘗試「檔案 → 匯入 → 匯入 3MF/STL/STEP…」，並檢查耗材對應。16 色是資料格式上限，不代表每台印表機都有 16 路耗材。

曲面容許誤差控制基本形狀的 tessellation（分段上限 512），不是任意網格修復或全域重網格。大型場景的匯出目前同步執行，還沒有背景工作與取消功能。

## 後續架構

1. 幾何：接入支援封閉實體的布林核心，增加 hole/union/difference、群組與材質邊界規則。
2. 操作：多選、對齊、吸附、工作平面、尺度標註、快捷鍵設定。
3. 專案：JSON Schema、遷移器、外部變更偵測、操作指令 API、縮圖與復原記錄。
4. 匯出：Bambu Studio 往返驗證、幾何分析報告、匯出預覽、背景工作。
5. 發行：Tauri 桌面封裝、跨平台 CI 與安裝包。現有 Rust lib 可獨立沿用。

## 第三方

Three.js 0.180.0，MIT 授權，詳見 `web/vendor/LICENSE`。Rust 套件版本由 Cargo.lock 固定。

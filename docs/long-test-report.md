# 30 分鐘長測報告（階段 5）

- 測試時間：2026/11/11 11:25:01，長度 30 分鐘（`pnpm test:long`，原始資料在 `test-results/long/`）
- 會議：3 人各用一個 Chrome（假鏡頭＋假麥克風），每人每分鐘輪流念約 17.8／16.1／19.8 秒自己的語言，聽自己的語言 → 同時 6 組 Gemini 翻譯
  - 小美（中文）：說 Meijia（macOS say）、選「繁體中文」
  - Emily（英文）：說 Samantha（macOS say）、選「英文」
  - 健太（日文）：說 Kyoko（macOS say）、選「日文」
- 環境：本機 `pnpm run dev`（網站與翻譯 Agent 都是開發模式）、LiveKit Cloud、Gemini 3.5 Live Translate

## 結論

| 項目 | 結果 | 標準 | 判定 |
|---|---|---|---|
| 翻譯沒有長時間中斷（講者說話時最久多久沒聽到譯音） | 17.0 秒 | < 10 秒 | **未通過** |
| 沒有改播原聲（「無法翻譯」） | 5 次 | 0 次 | **未通過** |
| Gemini 換線都接上 | goAway 13 次、換線 13 次（停頓時 13）、意外斷線 6、無法翻譯的錯誤 14 | 換線＝goAway、錯誤 0 | **未通過** |
| Agent 記憶體沒有越用越多 | 第 10.2 分 236.2 MB → 第 30 分 248.3 MB（+12.1 MB） | 增加 < 50 MB | 通過 |

## 分析（測完後補充，2026-11-11）

- **沒通過的三項，原因都是 Gemini 免費額度**：14 次「無法翻譯的錯誤」都是額度不足（1011「You exceeded your current quota…」）。其中 8 次是某條連線剛好開滿約 5 分鐘（4.97–5.09 分鐘）時被 Gemini 關掉，同一時間最多一條；其餘是被關後馬上重試又被拒、或換線時的新連線被拒。6 次「意外斷線」都在換線後、額度吃緊時（新連線收了聲音卻不回應）。每一次 Agent 都照備援規則撤下那組譯音（聽者改聽原聲並看到「無法翻譯」），15–46 秒後自動恢復。
- **程式本身的部分都正常**：13 次換線都在講者停頓時完成、聽者端延遲沒有越來越大（p50 1.5–3.0 秒）、LiveKit 0 次重新連線、記憶體穩定、送給 Gemini 的聲音只有 30–36%（安靜時不送）。
- **和前幾次比較**：第一次（全部聲音都送）額度錯誤 5 次、換線失敗 4 次、聽者端延遲越來越大（p50 到 7.3 秒）；第三次（有聲音才送，但「沒訊息＝斷線」會誤判）誤判 19 次、額度錯誤 28 次；這次（修好誤判）額度錯誤 14 次、改播原聲 5 次。
- **結論**：在免費額度下同時 6 組翻譯，大約每 5 分鐘會有一組暫停 15–46 秒（自動恢復）。要完全沒有中斷，需要 Gemini 付費層或同時翻譯的組數少一些（都還沒有實測）。
- 這次測完之後又修了一個問題：講者超過 2 分鐘沒說話時，Gemini 會關掉他的翻譯連線（現在每 60 秒送 0.1 秒靜音避免）。這次長測每個人每分鐘都說話，不受影響，所以沒有重跑。

## 延遲

Agent 端＝講者開口（音量）到 Gemini 送回第一段譯音；聽者端＝講者格子亮框到聽到譯音（含 LiveKit 傳輸，亮框本身約晚 0.3 秒）。

| 翻譯組（講者 → 語言） | Agent 端 p50／p95／最大（秒） | 句數 |
|---|---|---|
| Emily（英文） → ja | 1.6／3.8／3.9 | 30 |
| Emily（英文） → zh-Hant | 2.9／3.9／13.9 | 30 |
| 健太（日文） → en | 3.1／4.3／6.6 | 29 |
| 健太（日文） → zh-Hant | 2.8／3.7／4.1 | 29 |
| 小美（中文） → en | 3.2／3.6／3.8 | 30 |
| 小美（中文） → ja | 2.4／3.7／4.0 | 31 |

| 講者 → 聽者 | 聽者端 p50／p95（秒） | 句數 | 說話時最久沒聽到譯音（秒） | 說話時不是 AI 譯音的時間（秒） | 改播原聲次數 |
|---|---|---|---|---|---|
| Emily（英文） → 小美（中文）（zh-Hant） | 2.5／3.5 | 30 | 9.5 | 8.8 | 1 |
| 健太（日文） → 小美（中文）（zh-Hant） | 3.0／3.5 | 29 | 1.3 | 19.3 | 1 |
| 小美（中文） → Emily（英文）（en） | 2.8／3.3 | 30 | 12.2 | 12.8 | 1 |
| 健太（日文） → Emily（英文）（en） | 3.0／4.3 | 29 | 17.0 | 32.0 | 2 |
| 小美（中文） → 健太（日文）（ja） | 2.2／3.5 | 31 | 0.8 | 0.0 | 0 |
| Emily（英文） → 健太（日文）（ja） | 1.5／3.5 | 30 | 1.0 | 0.0 | 0 |

## 重連次數

- Gemini：goAway 13 次、換線 13 次（在停頓時 13 次、到期前強制 0 次；先開新連線 12 次、開不了改成關舊的再重連 1 次；換線時新連線被拒 30 次）、意外斷線 6 次、斷線太久撤下譯音 0 次、無法翻譯的錯誤 14 次
- LiveKit：瀏覽器重新連線 小美（中文） 0 次、Emily（英文） 0 次、健太（日文） 0 次；Agent 重新連線 0 次
- 字幕：小美（中文） 看到 283 段、Emily（英文） 看到 223 段、健太（日文） 看到 252 段

## Gemini 錯誤與恢復

| 時間（第幾分） | 翻譯組 | 狀況 | Gemini 回的原因 | 恢復 |
|---|---|---|---|---|
| 5.2 | Emily（英文） → zh-Hant | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 15.7 秒後恢復 |
| 9.4 | 健太（日文） → en | 意外斷線（timeout） | no message from Gemini | 46.3 秒後恢復 |
| 9.4 | 健太（日文） → en | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 46.0 秒後恢復 |
| 9.6 | 小美（中文） → en | 意外斷線（timeout） | no message from Gemini | 5 秒內接回（譯音沒有撤下） |
| 9.6 | 小美（中文） → ja | 意外斷線（timeout） | no message from Gemini | 16.0 秒後恢復 |
| 9.6 | 小美（中文） → ja | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 15.7 秒後恢復 |
| 9.6 | 健太（日文） → en | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 30.6 秒後恢復 |
| 9.9 | Emily（英文） → ja | 意外斷線（timeout） | no message from Gemini | 5 秒內接回（譯音沒有撤下） |
| 14.6 | 小美（中文） → en | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 46.1 秒後恢復 |
| 14.9 | 小美（中文） → en | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 30.6 秒後恢復 |
| 14.9 | Emily（英文） → zh-Hant | 意外斷線（timeout） | no message from Gemini | 5 秒內接回（譯音沒有撤下） |
| 14.9 | Emily（英文） → ja | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 15.7 秒後恢復 |
| 19.9 | Emily（英文） → zh-Hant | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 46.0 秒後恢復 |
| 20.2 | Emily（英文） → zh-Hant | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 30.6 秒後恢復 |
| 23.6 | 健太（日文） → zh-Hant | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 46.1 秒後恢復 |
| 23.8 | 健太（日文） → zh-Hant | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 30.6 秒後恢復 |
| 24.7 | 健太（日文） → en | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 15.7 秒後恢復 |
| 29.4 | 健太（日文） → zh-Hant | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 15.8 秒後恢復 |
| 29.9 | Emily（英文） → zh-Hant | 意外斷線（timeout） | no message from Gemini | 5 秒內接回（譯音沒有撤下） |
| 29.9 | 健太（日文） → en | 無法翻譯的錯誤（quota） | 1011 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: h | 15.7 秒後恢復 |

## 送給 Gemini 的音訊（講者有聲音時才送）

收到的講者音訊中實際送給 Gemini 的比例（其餘是安靜，不送、不算用量）；Gemini 在安靜時仍持續送回靜音，超過 1 秒的靜音不播放（略過的秒數）。

| 翻譯組（講者 → 語言） | 送出比例 | 開始送的次數 | 略過的靜音（秒） | 譯音片段 |
|---|---|---|---|---|
| Emily（英文） → ja | 31% | 30 | 1105 | 2188 |
| Emily（英文） → zh-Hant | 30% | 30 | 1108 | 2146 |
| 健太（日文） → en | 35% | 30 | 1073 | 2330 |
| 健太（日文） → zh-Hant | 36% | 30 | 1035 | 2397 |
| 小美（中文） → en | 33% | 31 | 1160 | 2105 |
| 小美（中文） → ja | 33% | 31 | 1150 | 2311 |

## 記憶體

Agent（這台電腦上翻譯 Agent 所有行程的 RSS 合計，每 30 秒）：

| 分鐘 | MB |
|---|---|
| 0 | 333 |
| 5.1 | 265.4 |
| 10.2 | 236.2 |
| 15.2 | 226.2 |
| 20.3 | 238.8 |
| 25.4 | 247.7 |
| 30 | 248.3 |

這場會議的 Agent 工作行程（每 60 秒自己回報）：最小 85.5 MB、最大 162.2 MB、最後 116.2 MB。

瀏覽器 JS heap（開始 → 結束）：小美（中文） 23.9 → 21.2 MB、Emily（英文） 20.8 → 21.4 MB、健太（日文） 21.6 → 22.1 MB

# 譯起開會：有 AI 即時口譯的視訊會議

[English](README.md) | **中文**

> 給不同語言的人一起開會的網頁視訊會議：每個人選自己想聽的語言，別人說外語時，AI 即時口譯（Gemini 3.5 Live Translate）會用你的語言說給你聽，同時顯示字幕。


## 示範影片

[![觀看示範影片（3 分 3 秒）](https://img.youtube.com/vi/vCYCPbjK1s4/hqdefault.jpg)](https://www.youtube.com/watch?v=vCYCPbjK1s4)

## 截圖

| 選擇我要聽的語言 | 聽 AI 譯音、看字幕 | 聽者改選日文 |
|---|---|---|
| ![語言面板](images/screen1.png) | ![會議中的 AI 譯音與英文字幕](images/screen2.png) | ![同一段中文翻成日文](images/screen3.png) |


## 1. 要解決的問題與使用者

| | |
|---|---|
| 使用情境 | 說不同語言的人一起線上開會：例如台灣學生和交換學生做分組報告，或成員分散在台灣、日本、美國的小團隊。 |
| 使用者 | 用電腦或手機瀏覽器開會的小團體（最多 8 人），不用安裝、不用帳號。 |
| 現在的問題 | 要有一個會雙語的人在中間口譯，又慢又累；不然就是大家一邊聽、一邊說，還要一邊讀機器翻譯的字幕。 |
| 我的目標 | 每個人說自己的語言，大約 3 秒後就能用自己的語言聽到別人說的話，不用任何設定。 |
| 系統的優勢 | 每位聽者各自選語言（13 種）；AI 譯音保留講者的語氣、節奏與音高，字幕跟著譯音出現；說同一種語言的人直接聽原聲；翻譯出問題時自動改播原聲，恢復後自動切回；已經上線，手機也能用。 |

## 2. 主要功能

- 按一下就能發起會議，把連結（像 `abc-defg-hij` 這樣的代碼）傳給別人，對方用任何瀏覽器加入。
- 每個人選自己想聽的語言，或選「原文」不翻譯。
- 有人說外語時，你會聽到用你的語言說出的 AI 即時口譯，他的畫面上會顯示「翻譯自中文」。
- 你的語言的字幕跟著 AI 譯音出現，一句一段。
- 翻譯暫時不能用時，改播原聲並顯示「無法翻譯」，翻譯恢復後自動切回。

## 3. 運作方式

### 系統架構

![系統架構](images/architecture.png)

網站（Next.js，放在 Vercel）只負責發給每個人 LiveKit 的通行證（token），以及在翻譯程式離開時把它叫回來，不經手任何聲音。聲音和影像都經過 LiveKit Cloud（WebRTC）傳送。翻譯 Agent（Python、LiveKit Agents，也放在 LiveKit Cloud）會加入每一場會議，針對「每位講者 × 有人想聽的每種語言」各開一條 Gemini 3.5 Live Translate 的 WebSocket 連線。Gemini 回傳翻好的語音和文字，Agent 把它們發布到會議裡，成為 `tx:<講者>:<語言>` 音軌和字幕串流；每個瀏覽器只訂閱自己該聽的那條聲音。

### 使用的技術與框架

| | 我用的 |
|---|---|
| 程式語言 | TypeScript（網站）、Python 3.13（翻譯 Agent） |
| 語音模型與 API | Gemini 3.5 Live Translate（`gemini-3.5-live-translate-preview`），透過 Gemini Live API：語音對語音翻譯，加上原話與譯文的逐字稿 |
| LLM、Agent 或 RAG | 用 LiveKit Agents 做的即時翻譯 Agent（沒有用 RAG） |
| 使用者介面 | Next.js 16、React 19、Tailwind CSS 4、LiveKit React hooks；自己設計的「墨紙」風格 |
| 其他套件與工具 | LiveKit Cloud（WebRTC）、livekit-client、livekit-server-sdk、websockets、Vitest、Playwright、pytest、ruff、pnpm、uv |
| 在哪裡執行 | 網站在 Vercel；翻譯 Agent 在 LiveKit Cloud Agents（孟買機房）；在 MacBook Air 上開發 |

### 最難的部分

為了省錢，Agent 只在有人說話時才把聲音送給 Gemini。一開始講者說完 2 秒就停止傳送，實際測試時，翻譯有時會在句子中間停住好幾秒。直接對 Gemini 做了大約 60 條連線的實驗後才找到原因：Gemini 會把最後幾個字扣著，等收到更多聲音才講出來。現在 Agent 會一直傳送，等譯音安靜 1.5 秒（句子還沒結束時等 4 秒）才送出 `audioStreamEnd`；改完之後，13 句測試句都一次完整講完。另外兩個難點：Gemini 大約每 9 分鐘會結束一條連線，所以 Agent 先用接續代碼開好新連線，再趁講者停頓時切換過去；LiveKit 只會把「誰在說話」告訴有訂閱那個人的參與者，所以「無法翻譯」的備援改成看講者的麥克風有沒有開。

## 4. 成果

- **做得好的地方**：30 分鐘長測（三人分別說中文、英文、日文，同時 6 組翻譯，Gemini 付費層）完全沒有改播原聲；有人說話時，最長只有 2.8 秒沒有譯音；18 次換線都在停頓時完成；Agent 記憶體沒有增加。後續修正之後的 12 分鐘長測，最長空白只有 1.0 秒。手機瀏覽器（用行動網路測試）也能加入、選語言、聽到翻譯。完整報告：[docs/long-test-report.md](docs/long-test-report.md)。
- **還做不好的地方與原因**：
  - Gemini 免費層同時跑 6 組翻譯會碰到額度上限，部分翻譯會中斷 15–46 秒（期間自動改播原聲），所以正式開會需要付費金鑰。
  - LiveKit 免費方案在一段時間沒人用之後，下一場會議要等 10–20 秒，翻譯程式才會啟動。
  - AI 譯音的聲音在長時間停頓後可能改變，或判錯性別（預覽版模型的已知限制）；日文、韓文翻成英文時，句子中間會停約 2 秒，因為動詞在句尾。
  - Gemini 在真人聲音上的語言偵測常常判錯，所以「翻譯自…」的標示改用講者自己選的語言。
  - 介面只有繁體中文；每場會議最多 8 人。
- **速度**：從開口到聽到譯音大約 3 秒（30 分鐘長測的聽者端：中位數 1.5–3.2 秒，95 百分位 3.5–4.3 秒）。
- **費用**：那場 30 分鐘的會議（三位講者、6 組翻譯）大約 2.2 美元；只有在有人說話時才會送出聲音。
- **接下來想加的功能**：會後用每個人的語言產生會議摘要、人名與專有名詞的詞彙表、英文介面。

## 5. 怎麼執行

需要：Node.js 20 以上與 pnpm、Python 3.11 以上與 [uv](https://docs.astral.sh/uv/)、一個 [LiveKit Cloud](https://cloud.livekit.io) 專案（免費方案就可以），以及 [Gemini API 金鑰](https://aistudio.google.com/apikey)。

1. 安裝套件並建立設定檔：`pnpm run setup`（會把 `.env.example` 複製成 `.env.local`、把 `translator/.env.example` 複製成 `translator/.env.local`）。
2. 填入你自己的金鑰：兩個檔案都要填 `LIVEKIT_URL`、`LIVEKIT_API_KEY`、`LIVEKIT_API_SECRET`，`translator/.env.local` 另外填 `GEMINI_API_KEY`。**絕對不要上傳 `.env.local`。**
3. 同時啟動網站和翻譯 Agent：`pnpm run dev`，再用 Chrome 打開 http://localhost:3000。
4. 一個人測試時，用一般視窗和無痕視窗當兩個人，只在其中一個開麥克風，並戴上耳機。

測試：`pnpm test`（網站單元測試）、`pnpm test:agent`（Agent 的 lint 與測試）、`pnpm test:e2e`（端對端測試，會用到真的 LiveKit 與 Gemini，會花一點錢）。部署（Vercel 與 LiveKit Cloud）照範例原本的說明：[docs/example-README.md](docs/example-README.md)。原本的中文使用說明在 [docs/user-guide.zh-TW.md](docs/user-guide.zh-TW.md)。

## 6. 使用的 AI 工具

- **Claude Code**（Anthropic）：由我決定 App 要做什麼，以及功能、取捨與費用；Claude Code 照階段寫出大部分程式、跑測試、部署，每個階段都由我親自測試後才接受。規格、決策紀錄與已知問題都在 [CLAUDE.md](CLAUDE.md)，commit 紀錄也是照階段排的。
- **Claude**（Anthropic，Claude App）：協助撰寫這份 README、畫系統架構圖，以及剪輯示範影片（剪接、字幕、旁白稿）。
- **Kokoro-82M**（開源語音合成，用 sherpa-onnx 執行）：示範影片的英文旁白。影片畫面與旁白都有說明這是 AI 語音。

## 7. 參考資料與致謝

- **他人的程式碼**：[livekit-examples/gemini-live-translate](https://github.com/livekit-examples/gemini-live-translate)（MIT 授權），commit [`4fe4eac`](https://github.com/livekit-examples/gemini-live-translate/commit/4fe4eac4391807c2279b4167d99906a2a3676159)。本專案以它為基礎：保留它的翻譯核心（Agent 的 router、Gemini session、音訊管線，以及 token API 派送 Agent 的部分）並大幅修改，網站介面則全部換掉。這個 repo 的第一個 commit 就是原封不動的範例（加上我的規格檔 `CLAUDE.md`），和它比對就能看出我改了哪些地方。範例原本的 README 在 [docs/example-README.md](docs/example-README.md)。
- **文件**：[Gemini Live Translate](https://aistudio.google.com/docs/live-api/live-translate)、[Gemini Live 連線管理](https://aistudio.google.com/docs/live-api/session-management)、[Gemini Live API 參考](https://aistudio.google.com/api-reference/live)、[LiveKit 文件](https://docs.livekit.io)、[Next.js 文件](https://nextjs.org/docs)、[Vercel 文件](https://vercel.com/docs)
- **模型與服務**：Gemini 3.5 Live Translate（Google）、LiveKit Cloud、Vercel
- **資料**：沒有使用資料集；自動測試用 macOS `say` 的合成語音（Meijia、Samantha、Kyoko）說話
- **聲音**：示範影片中，會議裡說的中文和英文是我自己的聲音；旁白是 AI 語音（Kokoro-82M）；所有翻譯語音都是 Gemini 產生的 AI 語音
- **圖片與圖示**：logo 與線條圖示是為這個專案畫的 SVG；字型 Noto Serif TC、Noto Sans TC、Manrope、JetBrains Mono（SIL Open Font License）
- **授權**：MIT，沿用範例的授權（見 [LICENSE](LICENSE)）

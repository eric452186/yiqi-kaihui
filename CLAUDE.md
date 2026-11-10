# CLAUDE.md — 譯起開會（多語言視訊會議）

> 本專案的規格與進度都在這份檔案。每次開始工作先讀完；每完成一個階段就更新「進度」。
> 規格版本：2026-11-10 第 2 版（翻譯語音改用 Gemini 3.5 Live Translate，已與使用者確認）

## 一句話
介面仿照 Google Meet 的網頁版視訊會議：每位參與者選一種語言（或「原文」），別人說外語時，就聽到 Gemini 3.5 Live Translate 保留講者語調與音色的 AI 譯音，並看到同步字幕。

## 專案基礎
以 LiveKit 官方範例 livekit-examples/gemini-live-translate（MIT 授權）為底：Next.js 前端＋Python 翻譯 Agent。
保留它的翻譯核心（Agent 的 router、Gemini session、音訊管線，token API 的 Agent 派送），把前端換成 Meet 風格介面，並依本規格調整。範例的程式碼是第一手參考：改之前先讀懂。

## 工作規則（給 Claude Code）
1. 使用者不會用終端機。所有指令由你執行；需要使用者動手的事（安裝視窗、登入網站、貼金鑰）用一步一步的白話說明。
2. 一次只做使用者指定的階段。規格外的功能、按鈕、設定一律不做；你覺得必要時先問使用者，同意後先更新本檔規格再做。
3. 新的 API 不要憑記憶寫：Gemini 3.5 Live Translate（2026/06 推出）、Gemini Live API 連線管理、LiveKit Agents／text streams／participant attributes，動手前先讀「參考文件」與範例程式碼；實測確認的細節寫進「已確認的細節」。
4. 金鑰只放根目錄 `.env.local` 與 `translator/.env.local`（都在 .gitignore）。不寫進程式碼、不印在對話或 log、不進 git、不出現在前端程式碼。
5. 介面文字一律繁體中文（台灣用語），集中在 `src/lib/strings.ts`。
6. 邏輯（聽音規則、字幕過濾與分段、語言代碼對照）寫成純函式並有單元測試；Agent 沿用範例既有的 Python 測試並保持通過。
7. 本機開發時網站與翻譯 Agent 要同時跑（照範例的 `pnpm run dev`）。
8. 完成階段時：逐項回報驗收結果 → 告訴使用者怎麼親自驗收 → 更新本檔「進度」「決策紀錄」「已知問題」→ git commit（訊息：`stage N: 摘要`）。
9. 多人測試：Chrome 一般視窗＋無痕視窗＝兩位參與者；同一台電腦只讓一個視窗開麥克風，並請使用者戴耳機。
10. 能自己驗證的先自己驗證：用 Code 分頁的預覽（Browser 窗格）截圖、看 console、看 Agent log；需要鏡頭麥克風的情境可用 Playwright 搭配 Chrome 假裝置旗標測試。

## 功能範圍（已確認）
### 要做
- 首頁：「發起會議」產生會議代碼（格式 `abc-defg-hij`，小寫英文字母 3-4-3）；輸入代碼或完整連結後「加入」。
- 會前預覽：鏡頭預覽、麥克風／鏡頭開關、麥克風／喇叭／鏡頭裝置選單、輸入名字（不登入，記在 localStorage）、「立即加入」。
- 會議室：視訊格子、說話中亮框、靜音圖示、自己的小畫面（右下）、底部列（左：時間｜會議代碼；中：麥克風、鏡頭、翻譯、掛斷；右：會議詳細資料）。翻譯 Agent 不顯示格子。
- 「你的會議已準備就緒」卡片（只給發起會議的人看，含連結與複製）；會議詳細資料面板（連結與複製）。
- 離開頁：「你已離開會議」、「重新加入」、「返回主畫面」。
- 語音翻譯面板：「你偏好的語言」＝原文或一種語言；每人自己選，沒有主持人。
- AI 翻譯語音：Gemini 3.5 Live Translate，保留講者的語調、節奏、音高；背景不留原音。
- 翻譯字幕：跟著 AI 譯音同步出現，只顯示自己選的語言；選原文不顯示字幕。
- 講者實際說的語言由模型自動偵測（照 2026/10 新版 Meet）。

### 不做（使用者另外要求才做）
主持人功能、電腦合成語音（speechSynthesis）、背景原音、同語言與自己的字幕、分享畫面、雙語字幕、聊天室與聊天翻譯、字幕字型與顏色設定、設定對話框、表情、舉手、錄影、計時器、背景特效、參與者清單、活動、Gemini 筆記、意見回饋、登入帳號、行動 App、Google 日曆、撥入電話。

## 語言規則（核心邏輯）
每位參與者的 `attributes.lang`（沿用範例的屬性名稱）＝ `"none"`（原文，沿用範例的 NATIVE_LANG）或下方語言代碼。預設 `"none"`。
lang 同時代表「我要聽的語言」與「我平常說的語言」；講者實際說的語言由模型自動偵測，臨時換語言也照翻。

| 我的 lang | 講者的 lang | 我聽到 | 我看到的字幕 |
|---|---|---|---|
| none | 任何 | 講者原聲 | 無（不顯示字幕區） |
| X | X（相同） | 講者原聲 | 無 |
| X | Y 或 none（不同） | `tx:<講者>:X` 的 AI 譯音；不訂閱講者原聲 | X 字幕，名字列「名字（原文語言：Z）」 |
| 任何 | 我自己 | 不播放 | 無 |

補充規則：
- Agent 只為「未靜音的講者 × 房間裡有人要、且不同於講者 lang、不是 none 的語言」開翻譯 session（照範例 router）；講者靜音後保留 10 秒再關；講者離開立即關。
- `translationConfig.echoTargetLanguage = true`：講者臨時改說聽者的語言時，AI 會照念一次，聽者不會聽到空白。
- 原文語言 Z＝Live Translate 輸入轉錄偵測到的語言；沒有時名字列只顯示名字。
- 備援：該翻譯的講者在說話、但 5 秒內沒有對應的 tx 音軌，或 Agent 不在房間 → 改播原聲，格子顯示「無法翻譯」；tx 音軌出現後自動切回。
- 正在播某講者的 AI 譯音時，他的格子右上顯示「翻譯自Z」（不知道 Z 時顯示「翻譯中」），對應影片的 Translating from English。
- 每場最多 8 人（沿用範例）。
- 已知限制（官方文件）：譯音的聲音可能不穩，例如長時間停頓後聲音改變、性別判錯、多人快速對話時只用一種聲音。

## 支援語言（第一版）
lang 值＝Live Translate 的 BCP-47 代碼；前端與 Agent 兩邊清單必須一致。

| 顯示名稱 | lang | 字幕「原文語言」顯示 |
|---|---|---|
| 繁體中文 | zh-Hant | 中文 |
| 簡體中文 | zh-Hans | 中文 |
| 英文 | en | 英文 |
| 日文 | ja | 日文 |
| 韓文 | ko | 韓文 |
| 西班牙文 | es | 西班牙文 |
| 法文 | fr | 法文 |
| 德文 | de | 德文 |
| 義大利文 | it | 義大利文 |
| 葡萄牙文（巴西） | pt-BR | 葡萄牙文 |
| 越南文 | vi | 越南文 |
| 泰文 | th | 泰文 |
| 印尼文 | id | 印尼文 |

偵測到的語言代碼不在表內時，用語言前綴對照（`zh-*` → 中文、`pt-*` → 葡萄牙文…）；仍對不到就只顯示名字。

## 技術架構
- 前端：Next.js 16（App Router）、React 19、TypeScript；新介面用 Tailwind CSS 4；`livekit-client`、`@livekit/components-react`（用 hooks，自己做介面）、`livekit-server-sdk`（token 與 Agent 派送）。Node.js 26 LTS；pnpm（照範例）。
- 翻譯 Agent（`translator/`）：Python 3.11+、uv、livekit-agents（照範例版本）；以 v1beta BidiGenerateContent WebSocket 連 Gemini（照範例）；模型代碼由 `GEMINI_MODEL` 設定，預設 `gemini-3.5-live-translate-preview`。
- 音訊：講者聲音 16kHz PCM 進、24kHz 譯音出，發布成 `tx:<講者 identity>:<lang>` 音軌；字幕走 `lk.translation` 文字串流（attributes：`target_lang`、`final`，階段 4 加上 `source_lang`）。
- 部署：網站放 Vercel（Hobby 免費方案）；Agent 放 LiveKit Cloud Agents（`lk agent create` / `lk agent deploy`）。
- 瀏覽器：翻譯在雲端進行，桌機與手機的主流瀏覽器都能聽到譯音。

資料流：
```
說話的人麥克風 → LiveKit（原聲音軌）→ 翻譯 Agent ⇄ Gemini 3.5 Live Translate
翻譯 Agent → LiveKit：tx:<講者>:<語言> 音軌＋ lk.translation 字幕
聽的人：依語言規則訂閱原聲或 tx 音軌；字幕只顯示 target_lang＝自己語言的部分
網站（Vercel）只發 token（含派送 Agent），不經手聲音；Gemini 金鑰只在 Agent
```

### LiveKit 約定
- 房間名稱＝會議代碼；identity＝隨機 UUID；name＝使用者輸入的名字。
- participant attributes：`lang`（沿用範例）。
- token 權限：發布影音、訂閱、更新自己的 attributes；有效時間沿用範例（4 小時）；token 內派送翻譯 Agent（照範例的 RoomAgentDispatch）。

### 環境變數
```
# 根目錄 .env.local
LIVEKIT_URL=wss://<你的專案>.livekit.cloud
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=

# translator/.env.local
LIVEKIT_URL=wss://<你的專案>.livekit.cloud
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
GEMINI_API_KEY=
# GEMINI_MODEL=gemini-3.5-live-translate-preview（可省略）
```

### 常用指令
沿用範例：`pnpm run setup`、`pnpm run dev`（同時跑網站與 Agent，http://localhost:3000）。建置、測試、lint 的指令由 Claude 在階段 0 確認後補在這裡。

## 介面規格
- 參考截圖在 `docs/reference/`（README.md 有每張說明）。版面、間距、圓角、顏色、按鈕位置盡量接近截圖。
- 品牌限制：不使用 Google、Google Meet 的名稱、logo、四色標誌、官方標語與插圖。產品名「譯起開會」（暫定，可改）、logo 與插圖自己設計（簡單 SVG）、標語自己寫。
- 字型：Roboto＋Noto Sans TC（next/font）；圖示：Material Symbols Outlined。範例原本的字型與頁面在階段 2 結束時移除。
- 顏色參考值：會議室背景約 #131314、側邊面板約 #1e1f20、一般圓形按鈕約 #333537、膠囊標籤約 #2a2d30、主按鈕藍約 #0b57d0、啟用中（翻譯開啟）淺藍底約 #a8c7fa、資訊框深藍約 #0842a0、關閉中的麥克風／鏡頭按鈕淺紅底約 #f9dedc、掛斷紅約 #dc362e、首頁與預覽頁白底。
- 畫面清單：
  - 首頁 `/`：上方 logo＋名稱與目前時間；大標題、副標；藍色「發起會議」（不做下拉選單）；「輸入會議代碼或連結」欄位＋「加入」（空白時停用）；原創插圖。
  - 會前預覽 `/[code]`（尚未加入時）：左邊預覽（名字在左上、麥克風／鏡頭圓鈕在下方中間）、下方三個裝置選單；右邊「準備好加入了嗎？」、名字欄位、藍色「立即加入」。
  - 會議室 `/[code]`（加入後）：深色背景；1 位遠端參與者時大畫面＋自己的小畫面在右下，多人時格子排列；名字在格子左下；說話時亮框；靜音圖示。
  - 底部列：左「下午4:01｜abc-defg-hij」；中：麥克風、鏡頭（關閉時淺紅底）、翻譯（啟用時淺藍底）、掛斷（紅色膠囊）；右：會議詳細資料。
  - 語音翻譯面板（右側）：標題列（標題「語音翻譯」、Beta 標籤、關閉）、原創插圖、「你偏好的語言」外框下拉（原文＋支援語言）、耳機提示、「翻譯會導致對話延遲」。
  - 字幕區（lang ≠ none 時）：視訊區上縮，底部字幕區；每段＝頭像（名字首字＋顏色）、名字列（灰色小字）、字幕（白色大字）；同一句分段到達時接在同一行，final 後換新一段；最多顯示最近 3 段，自動捲動。
  - 講者標籤：格子右上膠囊「翻譯自Z」或「無法翻譯」。
  - 你的會議已準備就緒：左下白色卡片，標題、說明、連結＋複製、關閉。
  - 離開頁：「你已離開會議」、「重新加入」、「返回主畫面」。
- 除錯面板：只有網址加 `?debug=1` 才顯示（開發用，不算功能）。

## 參考文件（寫程式前先讀）
- Gemini Live Translate：https://ai.google.dev/gemini-api/docs/live-api/live-translate
- Gemini Live 連線管理：https://ai.google.dev/gemini-api/docs/live-api/session-management
- LiveKit 官方範例：https://github.com/livekit-examples/gemini-live-translate （README 與程式碼）
- 範例解說（DeepWiki）：https://deepwiki.com/livekit-examples/gemini-live-translate
- LiveKit 文件：https://docs.livekit.io （Agents、LiveKit Cloud 部署、React components、text streams、participant attributes）
- Next.js：https://nextjs.org/docs
- Vercel：https://vercel.com/docs

## 已確認的細節
（Claude Code 實測後填寫：範例的檔案結構、語言清單、屬性名稱與常數、腳本、套件版本、Live Translate 的實際欄位名稱等。）

## 進度
目前階段：0

| 階段 | 內容 | 狀態 | 完成日 | 備註 |
|---|---|---|---|---|
| 0 | 環境與官方範例跑起來 | 未開始 | | |
| 1 | Meet 風格介面（靜態畫面） | 未開始 | | |
| 2 | 接上真的視訊 | 未開始 | | |
| 3 | 語言選擇與 AI 翻譯語音 | 未開始 | | |
| 4 | 翻譯字幕 | 未開始 | | |
| 5 | 穩定性與細節 | 未開始 | | |
| 6 | 部署上線 | 未開始 | | |

狀態：未開始／進行中／完成（完成時填日期與 commit）。

## 決策紀錄
- 2026-11-10：功能只做「AI 翻譯語音」與「翻譯字幕」，加上必要的基本會議功能；每人自選語言、沒有主持人、講者語言自動偵測；影片中沒介紹的按鈕不放；介面繁體中文。
- 2026-11-10（更正）：翻譯語音改用 Gemini 3.5 Live Translate，保留講者語調與音色，取代先前的電腦語音方案；背景不留原音。
- 2026-11-10：以 LiveKit 官方範例 gemini-live-translate 為基礎，翻譯在雲端 Agent 進行（官方驗證過的做法，比在瀏覽器裡翻穩定）。
- 2026-11-10：字幕只跟著 AI 譯音出現；同語言的人與自己說話不顯示字幕。
- 2026-11-10：echoTargetLanguage 設為 true，處理講者臨時改說聽者語言的情況。
- 2026-11-10：Live Translate 仍是預覽版，模型代碼放 GEMINI_MODEL，Google 改名時只改設定。

## 已知問題
（目前沒有）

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
在專案根目錄執行（階段 0 實測確認，2026-11-10）：

| 用途 | 指令 | 階段 0 結果 |
|---|---|---|
| 安裝兩邊套件、建立 .env.local 範本 | `pnpm run setup`（已有的 .env.local 不會被覆蓋） | 正常 |
| 同時跑網站＋翻譯 Agent | `pnpm run dev`（http://localhost:3000；Code 分頁預覽用 `.claude/launch.json` 的 `dev`） | 正常 |
| 只跑網站／只跑 Agent | `pnpm run dev:web`／`pnpm run dev:agent` | — |
| 建置網站 | `pnpm run build` | 通過 |
| 網站 lint | `pnpm run lint` | 範例原有 3 個錯誤（見已知問題） |
| Agent 單元測試 | `cd translator && uv run pytest` | 11 passed |
| Agent lint／排版 | `cd translator && uv run ruff check`／`uv run ruff format` | 範例原有 4 個錯誤（見已知問題） |
| 部署 Agent（階段 6） | `cd translator && lk agent create --secrets-file .env.local .`（第一次），之後 `lk agent deploy` | 尚未執行 |

前端目前沒有單元測試指令（範例沒有）；之後加上測試框架時把指令補在這裡。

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
（2026-11-10 階段 0 實測；之後的階段繼續補充）

### 本機環境
- macOS 27.2（Apple Silicon）。Node.js v26.13.0（Homebrew `node`）、npm 11.20.0；pnpm 由 corepack（Homebrew `corepack` 0.36.0）依 package.json 的 `packageManager: pnpm@10.18.0` 自動使用 10.18.0；uv 0.13.5；Python 3.13.17（uv 管理，`translator/.venv`，與 translator/Dockerfile 的 3.13 一致）；git 2.39.5；LiveKit CLI `lk` 2.19.3（Homebrew）；Google Chrome 157。
- 網站套件：next 16.3.8（Turbopack）、react／react-dom 19.2.4、livekit-client 2.19.0、@livekit/components-react 2.9.21、@livekit/components-styles 1.2.0、livekit-server-sdk 2.15.3、typescript 5.9.3、eslint 9.39.4。
- Agent 套件：livekit-agents 1.5.11、livekit（rtc）1.1.8、websockets 16.0、python-dotenv 1.2.2、google-genai 2.5.0（有裝，但範例沒用 SDK）。

### 範例來源與比對
- 上游 livekit-examples/gemini-live-translate commit 4fe4eac（2026-10-22）。第一個 commit（de69b2e，`stage 0: import official example`）是未修改的上游程式碼，`git diff de69b2e -- src translator` 可看我們改了什麼。
- 根目錄 AGENTS.md（範例附的 Next.js 規則）：Next.js 16 和舊版差很多，寫 Next.js 程式前先讀 `node_modules/next/dist/docs/` 的對應文件。
- translator/AGENTS.md 與 translator/.claude/skills/livekit-agents/：LiveKit Agents 開發指引，建議用 `lk docs search`／`lk docs get-page` 查最新文件。

### 範例檔案結構
| 路徑 | 內容 |
|---|---|
| `src/app/page.tsx` | 首頁：Create session → `/session/<UUID>` |
| `src/app/api/token/route.ts` | `GET /api/token?room=&identity=&name=` → `{ token, serverUrl }`；token 內派送 Agent |
| `src/app/session/[id]/page.tsx` | 會前頁：名字＋語言（預設 en），存 sessionStorage `lt.displayName`、`lt.lang` |
| `src/app/session/[id]/room/` | 會議室：RoomClient（取 token、LiveKitRoom、RoomAudioRenderer、StartAudio）、InCall（把 lang 寫進 attributes、版面）、VideoGrid／ParticipantTile／SelfView、ControlBar／LanguagePill、CaptionsSidebar（字幕）、useTranslationRouting.ts（聽音路由）、icons.tsx |
| `src/lib/config.ts` | `MAX_PARTICIPANTS=8`、`NATIVE_LANG="none"`、`PARTICIPANT_LANG_ATTR="lang"` |
| `src/lib/languages.ts` | 語言清單（16 種＋none） |
| `translator/src/agent.py` | `AgentServer`、`@server.rtc_session(agent_name="gemini-translator")`；只自動訂閱音訊；設 `lk.agent.state=listening` |
| `translator/src/router.py` | TranslationRouter：需求＝(講者, 目標語言)；狀態變動 250ms 後重算；不再需要時寬限 10 秒才關；講者離開立即關 |
| `translator/src/session.py` | GeminiSession：每組（講者→語言）一條 Gemini WebSocket；發布 tx 音軌與 lk.translation 字幕；失敗時指數退避重連 |
| `translator/src/audio.py` | 16kHz 進／24kHz 出的 PCM 轉換 |
| `translator/src/config.py` | 常數（模型、取樣率、debounce、寬限、退避） |
| `translator/tests/test_router.py` | router 需求計算的單元測試 |
| `scripts/setup.sh` | 建 .env.local（不覆蓋）＋ `pnpm install` ＋ `uv sync` |
| `Dockerfile`、`translator/Dockerfile` | 網站（node:22-slim、standalone）、Agent（uv＋Python 3.13，`uv run src/agent.py start`） |

### 屬性、常數與命名（範例）
- participant attribute `lang`；原文＝`"none"`。Agent 名稱 `gemini-translator`（token route 的 `TRANSLATOR_AGENT_NAME` 與 agent.py 必須一致）。
- token：TTL 4 小時；權限 roomJoin、canPublish、canPublishData、canSubscribe、canUpdateOwnMetadata；RoomConfiguration：派送 gemini-translator（metadata `{sessionId}`）、emptyTimeout 60 秒、departureTimeout 30 秒、maxParticipants 8。
- 範例的 identity＝`peer-<8 碼>`、房間名＝網址的 UUID。
- 譯音音軌：名稱 `tx:<講者 identity>:<lang>`、source＝microphone；前端靠名稱解析（最後一段是語言）。
- 字幕：text stream topic `lk.translation`，sender_identity＝講者，attributes：`target_lang`、`source_identity`、`final`（"true"/"false"）；每段 outputTranscription 送一則，Gemini `turnComplete` 時送一則空字串 final="true"。
- Agent 參數：`RECONCILE_DEBOUNCE_SEC=0.25`、`SESSION_GRACE_SEC=10`、重連退避 0.5→1→2→4→8→16→30 秒，連續 5 次失敗後記 ERROR，之後以最長間隔持續重試。
- 語言清單（範例）：en、es、fr、de、it、pt、ja、ko、zh、ar、hi、ru、tr、nl、pl、sv，加上 none（"None — Native"）。

### Gemini Live Translate（範例 session.py 的實際寫法）
- 連線：raw WebSocket `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=<GEMINI_API_KEY>`（沒用 google-genai SDK）。
- setup：`model: "models/gemini-3.5-live-translate-preview"`、`outputAudioTranscription: {}`、`generationConfig.responseModalities: ["AUDIO"]`、`generationConfig.translationConfig: { targetLanguageCode, echoTargetLanguage: false }`、`realtimeInputConfig.automaticActivityDetection.disabled: false`。
- 輸入：收到 `setupComplete` 後才送 `realtimeInput.audio { mimeType: "audio/pcm;rate=16000", data: <base64> }`。
- 輸出：`serverContent.modelTurn.parts[].inlineData.data`（24kHz PCM）、`serverContent.outputTranscription.text`、`serverContent.turnComplete`。
- 實測（headless Chrome＋macOS 合成中文語音，zh→ja）：Gemini setup 約 0.2 秒完成；開始說話後約 3–6 秒出現第一段日文字幕與譯音；聽者只訂閱 1 條音軌（tx），沒有訂閱原聲。

### LiveKit 專案
- LiveKit Cloud 專案目前沒有已部署的 Agent（`lk agent list`：No agents found），派送都會到本機 `pnpm run dev` 的 Agent；本機 Agent 連到的區域是 Japan。階段 6 部署後雲端與本機 Agent 同名，開發時要留意派送到哪一個。

### 範例和本規格的差異（留給之後的階段）
- 語言清單 16 種、代碼 zh／pt → 階段 3 換成本規格的 13 種 BCP-47（zh-Hant、zh-Hans、pt-BR…）。
- `GEMINI_MODEL` 寫死在 translator/src/config.py、`echoTargetLanguage: false` → 階段 3 改讀環境變數、改成 true。
- router 不翻譯 lang＝none 的講者（程式註解：語言不明就不翻），範例前端這時又會取消訂閱原聲，所以「聽者 X、講者 none」會完全聽不到；本規格要聽到 AI 譯音 → 階段 3 處理。
- 字幕沒有 `source_lang`、沒開 inputAudioTranscription → 階段 4。
- 介面英文、字型 Instrument Serif／DM Sans／DM Mono、會前頁選語言、sessionStorage → 階段 1–2 換成 Meet 風格介面。

## 進度
目前階段：1（尚未開始）

| 階段 | 內容 | 狀態 | 完成日 | 備註 |
|---|---|---|---|---|
| 0 | 環境與官方範例跑起來 | 完成 | 2026-11-10 | commit `stage 0: base on official example`（上游基準 de69b2e）；自動測試 zh→ja 譯音＋字幕通過；使用者親自驗收通過（2026-11-10） |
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
- 2026-11-10：Node.js 26 LTS 用 Homebrew 安裝（`brew install node`，v26.13.0），不用 nodejs.org 的 .pkg：這台 Mac 原本就用 Homebrew 管 Node（node@24），.pkg 裝在 /usr/local 會被 Homebrew 版蓋過。原本的 node@24 只做 unlink、沒有刪除（`brew link --overwrite node@24` 可切回）；整個過程不用輸入 Mac 密碼。
- 2026-11-10：pnpm 交給 corepack（Homebrew `corepack`）依範例的 `packageManager` 固定用 pnpm 10.18.0（Node 25 起不再內建 corepack），與範例一致。
- 2026-11-10：範例取自上游 commit 4fe4eac；第一個 commit 保留未修改的上游程式碼當比對基準。範例附的 CLAUDE.md（只有 `@AGENTS.md` 一行）不採用，保留它的 AGENTS.md。
- 2026-11-10：兩個 .env.local 從使用者之前跑範例的資料夾複製（使用者同意），只取規格的 4 個變數；舊資料夾多出的 MEETING_PASSCODE 沒帶過來（目前的範例沒用到）。
- 2026-11-10：translator 用 uv 管理的 Python 3.13（與 translator/Dockerfile 一致），不用系統的 Python 3.12。

## 已知問題
- 範例原有的 lint 錯誤（階段 0 不改範例程式）：`pnpm run lint` 有 3 個 react-hooks/set-state-in-effect（session/[id]/page.tsx、room/RoomClient.tsx、room/SelfView.tsx，這些頁面階段 1–2 會被取代）；`uv run ruff check` 有 4 個（tests/test_router.py 未使用的 noqa 與變數）。build 與 pytest 都正常。
- Agent 把 Gemini 金鑰放在 WebSocket 網址的 `?key=`；萬一錯誤訊息帶出網址，金鑰可能出現在 log（工作規則 4）。階段 5 安全檢查時確認，必要時改用 header 傳金鑰。
- `pnpm install` 會提示「Ignored build scripts: unrs-resolver」（pnpm 10 預設擋套件的安裝腳本），目前 lint 與 build 不受影響。

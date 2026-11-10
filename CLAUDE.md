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
- 正在播某講者的 AI 譯音時，他的格子右上顯示「翻譯自Z」（不知道 Z 時顯示「翻譯中」），對應影片的 Translating from English。（階段 4 起 Z＝輸入轉錄偵測到的語言（講者最近一次偵測結果）；講者還沒開口、還沒偵測到時顯示「翻譯中」。階段 3 曾暫時用講者自己選的 lang。）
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
- 音訊：講者聲音 16kHz PCM 進、24kHz 譯音出，發布成 `tx:<講者 identity>:<lang>` 音軌；字幕走 `lk.translation` 文字串流（attributes：`target_lang`、`source_identity`、`final`（一句話結束：句尾的句號／問號／驚嘆號，或講者停頓）、`source_lang`（階段 4，偵測到的原文語言））。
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

| 用途 | 指令 | 最近結果（階段 4，2026-11-10） |
|---|---|---|
| 安裝兩邊套件、建立 .env.local 範本 | `pnpm run setup`（已有的 .env.local 不會被覆蓋） | 正常（階段 0） |
| 同時跑網站＋翻譯 Agent | `pnpm run dev`（http://localhost:3000；Code 分頁預覽用 `.claude/launch.json` 的 `dev`） | 正常 |
| 只跑網站／只跑 Agent | `pnpm run dev:web`／`pnpm run dev:agent` | — |
| 建置網站 | `pnpm run build` | 通過 |
| 網站 lint | `pnpm run lint` | 0 個錯誤 |
| 前端單元測試（Vitest，只測 `src/**/*.test.ts` 的純函式） | `pnpm test` | 238 passed |
| 端對端測試（Playwright＋本機 Chrome 假鏡頭／假麥克風，`tests/e2e`；連真的 LiveKit Cloud、本機 Agent 與 Gemini，網站沒在跑時自動 `pnpm run dev`） | `pnpm test:e2e` | 6 passed（約 1.9 分鐘） |
| Agent 單元測試 | `cd translator && uv run pytest` | 63 passed |
| Agent lint／排版 | `cd translator && uv run ruff check`／`uv run ruff format` | 0 個錯誤／已排版（全形標點那幾行用 `# noqa: RUF001`，見階段 4） |
| 部署 Agent（階段 6） | `cd translator && lk agent create --secrets-file .env.local .`（第一次），之後 `lk agent deploy` | 尚未執行 |

注意：Next.js 16 同一個資料夾只能有一個 `next dev`（鎖檔 `.next/dev/lock`）；開新的開發伺服器前要先停掉舊的（例如前一個對話留下的）。`next build` 可以和 `next dev` 同時跑。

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
- Gemini Live Translate：https://aistudio.google.com/docs/live-api/live-translate
- Gemini Live 連線管理：https://aistudio.google.com/docs/live-api/session-management
- Gemini Live API 參考（setup 欄位、伺服器訊息）：https://aistudio.google.com/api-reference/live
- （2026-11 Gemini 文件從 ai.google.dev 搬到 Google AI Studio，舊網址會轉到「Page Not Found」。在 Code 分頁的 Browser 窗格開新網址也會跳成 404，改讀網址後面加 `.md` 的純文字版，例如 `…/docs/live-api/live-translate.md`；全部頁面的索引在 https://aistudio.google.com/llms.txt。）
- LiveKit 官方範例：https://github.com/livekit-examples/gemini-live-translate （README 與程式碼）
- 範例解說（DeepWiki）：https://deepwiki.com/livekit-examples/gemini-live-translate
- LiveKit 文件：https://docs.livekit.io （Agents、LiveKit Cloud 部署、React components、text streams、participant attributes）
- Next.js：https://nextjs.org/docs
- Vercel：https://vercel.com/docs

## 已確認的細節
（2026-11-10 階段 0、1 實測；之後的階段繼續補充）

### 本機環境
- macOS 27.2（Apple Silicon）。Node.js v26.13.0（Homebrew `node`）、npm 11.20.0；pnpm 由 corepack（Homebrew `corepack` 0.36.0）依 package.json 的 `packageManager: pnpm@10.18.0` 自動使用 10.18.0；uv 0.13.5；Python 3.13.17（uv 管理，`translator/.venv`，與 translator/Dockerfile 的 3.13 一致）；git 2.39.5；LiveKit CLI `lk` 2.19.3（Homebrew）；Google Chrome 157。
- 網站套件：next 16.3.8（Turbopack）、react／react-dom 19.2.4、livekit-client 2.19.0、@livekit/components-react 2.9.21、@livekit/components-styles 1.2.0、livekit-server-sdk 2.15.3、typescript 5.9.3、eslint 9.39.4。
- Agent 套件：livekit-agents 1.5.11、livekit（rtc）1.1.8、websockets 16.0、python-dotenv 1.2.2、google-genai 2.5.0（有裝，但範例沒用 SDK）。

### 範例來源與比對
- 上游 livekit-examples/gemini-live-translate commit 4fe4eac（2026-10-22）。第一個 commit（de69b2e，`stage 0: import official example`）是未修改的上游程式碼，`git diff de69b2e -- src translator` 可看我們改了什麼。
- 根目錄 AGENTS.md（範例附的 Next.js 規則）：Next.js 16 和舊版差很多，寫 Next.js 程式前先讀 `node_modules/next/dist/docs/` 的對應文件。
- translator/AGENTS.md 與 translator/.claude/skills/livekit-agents/：LiveKit Agents 開發指引，建議用 `lk docs search`／`lk docs get-page` 查最新文件。

### 範例檔案結構
階段 1 起，範例原本的 `src/app/layout.tsx`、`globals.css`、`page.tsx` 搬到 `src/app/session/`。**階段 2 已刪除整個 `src/app/session/`**（網址 `/session/...` 現在顯示「請檢查會議代碼」），只留下 `useTranslationRouting.ts`（階段 3 用）與 `CaptionsSidebar.tsx`（階段 4 參考）搬到 `src/components/room/example/`。**階段 3 已把路由 hook 改寫成 `src/components/room/useTranslationRouting.ts`**（判斷在 `src/lib/listening.ts`），刪除範例的 `src/lib/languages.ts`；`example/` 只剩 `CaptionsSidebar.tsx`（只改了語言名稱的 import）。**階段 4 已刪除 `CaptionsSidebar.tsx` 與整個 `example/`**（字幕改由 `src/components/room/useTranslatedCaptions.ts` 接收、`CaptionsArea.tsx` 顯示），範例的前端程式到此全部換掉。下表是範例原本的結構（`git show de69b2e` 可看原檔）。

| 路徑 | 內容 |
|---|---|
| `src/app/session/layout.tsx`、`globals.css` | 範例的根 layout 與樣式（只套用在 `/session/...`） |
| `src/app/session/page.tsx` | 範例首頁（原本在 `/`，現在在 `/session`）：Create session → `/session/<UUID>` |
| `src/app/api/token/route.ts` | `GET /api/token?room=&identity=&name=` → `{ token, serverUrl }`；token 內派送 Agent |
| `src/app/session/[id]/page.tsx` | 會前頁：名字＋語言（預設 en），存 sessionStorage `lt.displayName`、`lt.lang` |
| `src/app/session/[id]/room/` | 會議室：RoomClient（取 token、LiveKitRoom、RoomAudioRenderer、StartAudio）、InCall（把 lang 寫進 attributes、版面）、VideoGrid／ParticipantTile／SelfView、ControlBar／LanguagePill、CaptionsSidebar（字幕）、useTranslationRouting.ts（聽音路由）、icons.tsx |
| `src/lib/config.ts` | `MAX_PARTICIPANTS=8`、`NATIVE_LANG="none"`、`PARTICIPANT_LANG_ATTR="lang"`（階段 2 加上 `MAX_NAME_LENGTH=40`，token API 也改用這裡的 `MAX_PARTICIPANTS`） |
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
- participant attribute `lang`；原文＝`"none"`。Agent 名稱 `gemini-translator`（`src/lib/config.ts` 的 `TRANSLATOR_AGENT_NAME`（階段 3 從 token route 搬過去）與 agent.py 必須一致）。
- token：TTL 4 小時；權限 roomJoin、canPublish、canPublishData、canSubscribe、canUpdateOwnMetadata；RoomConfiguration：派送 gemini-translator（metadata `{sessionId}`）、emptyTimeout 60 秒、departureTimeout 30 秒、maxParticipants 8。
- 範例的 identity＝`peer-<8 碼>`、房間名＝網址的 UUID（階段 2 起改成：identity＝伺服器產生的 UUID、房間名＝會議代碼）。
- 譯音音軌：名稱 `tx:<講者 identity>:<lang>`、source＝microphone；前端靠名稱解析（最後一段是語言）。
- 字幕：text stream topic `lk.translation`，sender_identity＝講者，attributes：`target_lang`、`source_identity`、`final`（"true"/"false"）；每段 outputTranscription 送一則，Gemini `turnComplete` 時送一則空字串 final="true"。（Live Translate 其實從不送 `turnComplete`，階段 4 改成「一句結束或講者停頓」送 final，並加上 `source_lang`，見「翻譯字幕（階段 4）」。）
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

### 新介面（階段 1，2026-11-10）
- 新增套件：tailwindcss 4.3.5、@tailwindcss/postcss 4.3.5（`postcss.config.mjs`）、vitest 5.1.0（`vitest.config.mts`，`@/` 指向 src）；@types/node 從 ^20 升到 26.6.6（配合 Node 26，也是 Vitest 的需求）。
- 兩個根 layout，樣式完全分開：`src/app/(main)/layout.tsx`（新介面：`lang="zh-Hant-TW"`、next/font、Tailwind、圖示字型）與 `src/app/session/layout.tsx`（範例原本的）。在兩邊之間切換會整頁重新載入（Next.js 的規則），樣式不會互相污染。
- 檔案：
  | 路徑 | 內容 |
  |---|---|
  | `src/app/(main)/page.tsx` | 首頁 `/` |
  | `src/app/(main)/[code]/page.tsx` | `/abc-defg-hij`：伺服器端檢查代碼（大寫或少了連字號 → 導到標準格式；格式不對 → `not-found.tsx`「請檢查會議代碼」），再交給 `MeetingClient` |
  | `src/app/(main)/[code]/[...rest]/page.tsx` | 其他對不到的網址（例如 `/a/b`）也顯示中文的「請檢查會議代碼」，不出現 Next.js 的英文 404 |
  | `src/app/icon.svg`、`favicon.ico` | 原創 logo（取代範例的 favicon） |
  | `src/components/meeting/` | `MeetingClient`（會前預覽 → 會議室 → 離開頁，網址不變）、`PreJoin`、`LeftMeeting` |
  | `src/components/room/` | `Room`、`VideoGrid`／`ParticipantTile`（含 `TranslationChip`、`MutedBadge`）、`SelfView`、`ControlBar`、`CaptionsArea`、`SidePanel`、`TranslationPanel`（＋插圖）、`DetailsPanel`、`ReadyCard`、`fakeData.ts` |
  | `src/components/home/`、`src/components/ui/` | 首頁元件；共用的 `Icon`、`Logo`、`Dropdown`（listbox，鍵盤 ↑↓／Enter／Esc）、`Avatar` |
  | `src/lib/strings.ts` | 所有介面文字（含語言顯示名稱 `languages`、原文語言名稱 `sourceLanguages`） |
  | `src/lib/meetingCode.ts` | 產生代碼（crypto 亂數）、驗證、把輸入（代碼、大寫、10 個字母、完整連結）轉成代碼 |
  | `src/lib/translationLanguages.ts` | 規格的 13 種語言＋原文選單、`getSourceLanguageLabel()`（取代碼第一段：zh-* → 中文） |
  | `src/lib/avatar.ts`、`gridLayout.ts`、`time.ts` | 頭像顏色與首字、格子排列（找出最大的 16:9 格子；1 人時填滿）、時間格式（下午4:01） |
  | `src/lib/storage.ts`、`hooks.ts` | 瀏覽器儲存（try/catch 包好）；時鐘、網址、記住的名字、元素尺寸、複製到剪貼簿的 hooks |
- 瀏覽器儲存：localStorage `yiqi.displayName`（名字，每打一個字就存）；sessionStorage `yiqi.host.<代碼>`（按「發起會議」時記下＝我是發起人）、`yiqi.readyCardShown.<代碼>`（準備就緒卡片已出現過）。
- 主題（`src/app/(main)/globals.css` 的 `@theme`）：顏色變成 Tailwind 類別，例如 `bg-room`（#131314）、`bg-panel`（#1e1f20）、`bg-control`（#333537）、`bg-chip`（#2a2d30）、`bg-primary`（#0b57d0）、`bg-active`（#a8c7fa）、`bg-info`（#0842a0）、`bg-off`（#f9dedc）、`bg-hangup`（#dc362e），文字色 `text-on-*`。自訂工具類別：`state-layer`（滑過／按下的半透明底）、`focus-ring`（鍵盤焦點框；深色區用 `[--focus-ring:var(--color-active)]`）、`scrollbar-thin`。
- 字型：next/font 的 Roboto（latin）＋ Noto Sans TC（`preload: false`，中文依 unicode-range 分段載入）。
- 圖示：Material Symbols Outlined 不在 next/font 的字型清單，改用 Google Fonts 圖示子集（`icon_names`，只下載用到的圖示）；網址由 `src/components/ui/Icon.tsx` 的 `ICON_NAMES` 自動排序產生，要用新圖示就把名稱加進清單（沒加 TypeScript 會報錯）。
- Turbopack 會丟掉 CSS 裡的遠端 `@import url(...)`：範例 globals.css 的 Instrument Serif／DM 字型其實從階段 0 就沒載入（階段 0 的 build 產物就沒有），所以新介面的字型一律用 next/font 或 `<link>`。
- 假資料（`src/components/room/fakeData.ts`）：階段 1 有 3 位假參與者、假裝置清單、3 句假字幕（13 種語言的譯文）。**階段 2 已刪除假參與者與假裝置**，只剩假字幕（講者清單 `FAKE_CAPTION_SPEAKERS`：陳怡君 zh-Hant、Emily Carter en，照「語言規則」過濾），階段 4 換成真的字幕後整個檔案刪除。
- 會議室的語言只存在畫面狀態（重新整理會回到原文），階段 3 才接到 participant attributes 與 localStorage。
- 開發時左下角的 Next.js 小圖示會蓋住底部列，已在 `next.config.ts` 設 `devIndicators: false`（錯誤畫面照常顯示）。
- 截圖驗收方式：Code 分頁的預覽窗格會縮放畫面，所以 1280×800、1920×1080 的精確截圖與互動檢查是用暫時腳本（playwright-core 驅動本機 Chrome，放在對話的暫存資料夾，沒有進專案）跑的，共 72 項；階段 2 起正式的 Playwright 測試放在 `tests/e2e`（`pnpm test:e2e`）。

### 接上真的視訊（階段 2，2026-11-10）
- token API：`POST /api/token`，JSON `{ room, name }` → `{ token, serverUrl }`（`Cache-Control: no-store`；GET 回 405）。`parseTokenRequest()`（`src/lib/tokenRequest.ts`）檢查：room 必須是標準會議代碼、name 去掉前後空白後 1–40 字、不能有控制字元，否則 400。identity 由伺服器 `randomUUID()` 產生（瀏覽器不能指定）。JWT 實際內容（e2e 解碼確認）：`sub`＝UUID、`name`、有效 4 小時、`video.room`＝代碼＋roomJoin／canPublish／canPublishData／canSubscribe／canUpdateOwnMetadata、`roomConfig` 派送 `gemini-translator`、maxParticipants 8、emptyTimeout 60、departureTimeout 30。
- 連線（照 LiveKit 文件建議，不用 `LiveKitRoom`）：按「立即加入」／「重新加入」時 `connectToMeeting()` 取 token、`new Room({ adaptiveStream: true, dynacast: true, audioCaptureDefaults, videoCaptureDefaults（720p）, audioOutput })`、`room.connect()`；成功後才切到會議室，用 `RoomContext.Provider` 提供給 hooks，`RoomAudioRenderer` 播放所有遠端聲音。進房後麥克風／鏡頭由 `useTrackToggle({ initialState })` 依會前預覽的選擇開啟（會前預覽的裝置先關掉、進房再由 LiveKit 開，照 LiveKit 官方 meet 範例）。
- **指定裝置一定要用 `{ exact: deviceId }`**：只寫 deviceId 時瀏覽器當成「偏好」，實測 Chrome 選了 fake_device_1 卻開成 fake_device_0。會前預覽切換（`track.setDeviceId({ exact })`）與進房（captureDefaults）都用 exact；記住的裝置拔掉時改用預設裝置。進房時傳的是選單上顯示的裝置（一定是現在接著的）。
- 會前預覽（`src/components/meeting/usePreviewMedia.ts`）：鏡頭和麥克風第一次一起要權限（只跳一次詢問視窗）；開關關掉就停止裝置；同一時間只跑一個開啟流程（livekit-client 的 `Mutex`）。失敗原因 `classifyMediaError()`：NotAllowedError→denied、NotFound／Overconstrained→notFound、NotReadable→inUse、其他→other；兩個一起要失敗時，denied 先查 `navigator.permissions` 再分開開有權限的那個（不會連跳兩次詢問），其他原因分開再試一次找出是哪一個。網站權限改成「允許」時（permissions 的 change 事件）自動重試；按預覽上的按鈕也會重試。裝置清單用 `Room.getLocalDevices(kind, false)`（不另外要權限）＋ devicechange 事件；沒權限時瀏覽器不給名稱 → 選單顯示「需要權限」。喇叭：瀏覽器沒有 `setSinkId`（Safari 等）時只有「系統預設」。
- 選擇記在 localStorage `yiqi.mediaPrefs`（JSON：micOn、camOn、micId、speakerId、camId，`parseMediaPrefs()` 壞掉的欄位用預設）。會議室裡開關麥克風／鏡頭不改這個預設；「重新加入」沿用離開前的狀態。
- 會議室：遠端參與者用 `useRemoteParticipants()` 再濾掉 `participant.isAgent`（翻譯 Agent 的 kind＝AGENT，identity 像 `agent-AJ_xxx`，第一個人進房後約 2–5 秒加入）。格子用 `useParticipantTracks`（鏡頭）、`useIsMuted`（沒有麥克風音軌也算靜音）、`useIsSpeaking`（靜音時不亮框）、`VideoTrack`；只有自己時自己的畫面放大在中間，有人時自己在右下小畫面；自己的畫面左右鏡像。頭像顏色用名字當種子（重新加入顏色不變）。
- 斷線：LiveKit 約 15 秒才發現網路斷了（之後狀態 Reconnecting），網路恢復後約 3 秒重新連上；所以另外聽瀏覽器的 online／offline 事件，關掉網路就馬上顯示「連線中斷，正在重新連線…」，連回來顯示「已重新連線」3 秒。不是自己掛斷的斷線（DisconnectReason ≠ CLIENT_INITIATED）→ 離開頁多一行「與會議的連線中斷了。」。
- 這個階段 Agent 會進房但不開任何 Gemini 翻譯（沒人設定 lang 屬性；Agent log 沒有 `translator.session`），所以大家都聽原聲、沒有 Gemini 費用。
- **每場上限實測沒有作用**：LiveKit Cloud 上用 API 建立 maxParticipants＝1 的房間，第 2 個人仍能進入；上限 2 人＋Agent 時第 2 個人也能進（共 3 位）。所以「這場會議已滿」的提示（`classifyJoinError()` 依 LiveKit 的錯誤訊息判斷）還沒真的出現過，見已知問題。
- Chrome 假裝置（e2e）：`--use-fake-device-for-media-stream=device-count=2` → 鏡頭 fake_device_0／fake_device_1，麥克風 Fake Default Audio Input／Fake Audio Input 1、2，喇叭 Fake Default Audio Output…；`--use-file-for-fake-audio-capture=<wav>` 播放測試程式產生的「模仿說話」聲音（純音會被降噪消掉）。`--use-fake-ui-for-media-stream` 會蓋過所有權限封鎖，所以拒絕權限的測試另開一個沒有這個旗標的 Chrome，再用 CDP `Browser.setPermission`（名稱 `camera`／`microphone`，要帶 `browserContextId`）封鎖。
- Code 分頁的預覽窗格（Browser 窗格）不允許使用鏡頭／麥克風：在那裡開會前預覽會看到「無法使用鏡頭和麥克風」說明（正常）；要測鏡頭用自己的 Chrome 或 `pnpm test:e2e`。
- 套件：新增 @playwright/test 1.65.0（用本機的 Google Chrome，`channel: "chrome"`，不下載瀏覽器）；移除 @livekit/components-styles（新介面不用）。
- 檔案（階段 2 新增或大改）：
  | 路徑 | 內容 |
  |---|---|
  | `src/app/api/token/route.ts` | POST token API（見上） |
  | `src/components/meeting/MeetingClient.tsx` | 會前預覽 → 連線 → 會議室 → 離開頁；記住選擇、加入／掛斷／重新加入、非自己掛斷的斷線 |
  | `src/components/meeting/connectToMeeting.ts` | 取 token＋建立 Room＋連線 |
  | `src/components/meeting/PreJoin.tsx`、`usePreviewMedia.ts`、`MediaProblemPanel.tsx` | 真的鏡頭預覽、裝置選單、權限問題說明 |
  | `src/components/room/Room.tsx` | 真的參與者、`useTrackToggle`、斷線／聲音被擋／裝置錯誤提示 |
  | `src/components/room/ParticipantTile.tsx` | `ParticipantTile`（格子）與 `SelfView`（右下小畫面）共用 LiveKit hooks |
  | `src/components/room/RoomNotices.tsx` | 底部列上方的提示 |
  | `src/components/room/example/` | 範例保留的 `useTranslationRouting.ts`、`CaptionsSidebar.tsx`（沒有畫面使用） |
  | `src/lib/tokenRequest.ts`、`mediaPrefs.ts`、`mediaErrors.ts`、`devices.ts` | 純函式（都有單元測試） |
  | `playwright.config.ts`、`tests/e2e/` | e2e：兩人通話（會前預覽、切換裝置、準備就緒卡片與複製、互相看到聽到、Agent 不顯示、靜音／亮框、鏡頭關閉、詳細資料複製、斷線重連、掛斷、格子消失、重新加入、返回主畫面）、拒絕權限、token API、加入失敗 |

### 語言與 AI 翻譯語音（階段 3，2026-11-10）
- **Live Translate 官方文件（2026-11-10 讀）**：
  - `generationConfig.translationConfig`：`targetLanguageCode`（BCP-47，預設 en）、`echoTargetLanguage`（預設 false；true＝輸入已經是目標語言時照念，false＝不出聲）。階段 3 改成 true。
  - 13 種語言代碼都在官方清單（zh-Hant、zh-Hans、pt-BR…；官方共 70 多種，另有 pt-PT、no／nb 等）。
  - 轉錄：官方範例把 `inputAudioTranscription`／`outputAudioTranscription` 放在 `generationConfig` 裡；範例程式把 `outputAudioTranscription` 放在 setup 最外層，實測照樣有譯文（階段 4 開輸入轉錄時要實測放哪裡）。偵測到的語言在 `serverContent.inputTranscription.languageCode`（`outputTranscription` 也有 `languageCode`）→ 階段 4 的 source_lang 來源。
  - 音訊：輸入 16 kHz、輸出 24 kHz、16-bit PCM；官方建議每次送 100 ms。範例每 10 ms 送一則（log：0.5 秒 50 則）→ 見已知問題。
  - 已知限制（官方）：聲音可能不穩（長停頓後改變、性別判錯、多人快速對話只用一種聲音）；語言偵測遇到重口音、相近語言（西班牙文／葡萄牙文）、快速切換時不準（只影響輸入轉錄）；背景噪音不一定都濾掉；開 echo 時，輸入已是目標語言的部分可能被背景聲音干擾。
- **Agent（translator/）**：
  - 模型：`config.gemini_model()` 在建立 Gemini 連線時才讀 `GEMINI_MODEL`（空白或沒填 → `gemini-3.5-live-translate-preview`）。不能在 config.py 載入時讀：agent.py 是 import 完才 `load_dotenv(".env.local")`。
  - setup 訊息抽成 `session.build_setup_payload(target_lang)`；連上 Gemini 的 log 印出 `(model=models/gemini-3.5-live-translate-preview, echoTargetLanguage=True)`；房間開始時 log `translation router ready for room=… (model=…)`。
  - `config.SUPPORTED_LANGS`＝13 種（和前端同順序；前端單元測試直接讀 config.py 比對）。
  - router：講者 lang＝none、沒設定、不認得 → 翻成所有聽者要的語言（Gemini 自動偵測，echo 讓講者其實說聽者的語言時照念）；聽者只算清單內的語言；**Agent 參與者（kind＝AGENT）不當講者也不當聽者**（避免兩個 Agent 互翻對方的譯音）。開 session 的條件、250 ms debounce、10 秒寬限、講者離開立即關照範例。
  - 實測（A 繁中說中文 → B 日文）：Gemini setup 約 0.2–0.3 秒；開始送音訊約 3 秒後出現第一段日文譯文與譯音；A 改選日文後約 10–11 秒（寬限＋debounce）關掉 `tx:A:ja`。
  - echo 實測（暫存腳本，沒進專案）：A 的 lang＝繁體中文、改說日文 → B（日文）照樣收到 AI 聲音（音量峰值 0.28），Agent log 的譯文是日文原句（「新製品の発売計画」）。
- **前端**：
  - 語言清單只有 `src/lib/translationLanguages.ts`（`isPreferredLang`、`parsePreferredLang`：不認得 → 原文）。
  - 記住語言：localStorage `yiqi.lang`；會議室畫面出現時讀一次（`useState(loadPreferredLang)`），面板改選時存回。別的分頁改語言不影響進行中的會議。
  - 寫入 attributes：`useLangAttribute` 在進房、改語言、重新連線（Reconnected）後呼叫 `localParticipant.setAttributes({ lang })`；每次都送（不先比對本地值，避免連續改兩次時漏送）。lang 沒有放進 token（token API 不變）。
  - **連線改成 `autoSubscribe: false`**（connectToMeeting.ts）：訂閱全由 `useTranslationRouting` 決定 —— 人的鏡頭一律訂閱；講者原聲只在 original／fallback 訂閱；Agent 的 tx 音軌只訂閱「我正在聽的那一條」；自己說話的 tx 永遠不訂閱。`RoomAudioRenderer` 只播已訂閱的聲音，所以不訂閱＝不播。用 `publication.isDesired`（不自動訂閱時一開始是 false）判斷要不要送訂閱請求。
  - 聽音規則（`src/lib/listening.ts` 的 `planListening`）：original／translation／waiting／fallback 四種狀態。Agent 不在 → 立刻 fallback；Agent 在但沒有 tx → 講者開口（`participant.isSpeaking`）開始計時，滿 5 秒 fallback；停頓不重新計時；fallback 維持到 tx 出現（Agent 回來但 tx 還沒出現時也維持原聲）；計時以「要等的那條 tx 名稱」為 key，換語言自然重來。
  - **不訂閱講者原聲也有說話亮框**：LiveKit 的「誰在說話」是伺服器算的（SpeakersChanged）；e2e 確認 B 只訂閱 tx 時，A 的格子仍有亮框。
  - 講者標籤 `TranslationChip`（`data-testid="translation-chip"`、`data-state="translating|unavailable"`）：translation 時「翻譯自Z」（Z＝講者 lang 的原文語言名稱；講者選原文或不認得 →「翻譯中」），fallback 時「無法翻譯」（圖示淺紅底）；waiting、original 不顯示。標籤文字前面有圖示字型的 ligature（例如 `translate`），測試用 `toContainText`。
  - 路由 store 用 `useSyncExternalStore`（訂閱房間事件時才套用訂閱，不在 render 裡做副作用）；監聽 ParticipantConnected／Disconnected、ParticipantAttributesChanged、TrackPublished／Unpublished／Subscribed／Unsubscribed／SubscriptionFailed、ActiveSpeakersChanged、ConnectionStateChanged、Reconnected；等譯音時用 setTimeout 到 5 秒再算一次。
  - 除錯面板（`?debug=1`，`src/components/room/DebugPanel.tsx`，左上角、不擋滑鼠）：我的 lang、Agent 在不在、每個人的 lang 與「我聽：原聲／tx:…／等待譯音（不播放）／原聲（無法翻譯）」、實際訂閱的聲音。測試用屬性：面板 `data-subscribed-audio`（tx 名稱或 `mic:<identity>`，逗號分隔）、`data-agent-present`；每列 `data-testid="debug-speaker"`、`data-identity`、`data-lang`、`data-listening`、`data-track`。
- **LiveKit**：token 裡的 Agent 派送只在房間建立時生效（官方文件：房間已經存在時忽略 token 的派送設定）→ Agent 離開房間後不會自己回來。e2e 用 `RoomServiceClient.removeParticipant` 把 Agent 移出房間（模擬 Agent 停止），再用 `AgentDispatchClient.createDispatch(代碼, "gemini-translator")`（等同 `lk dispatch create --room <代碼> --agent-name gemini-translator`）派回來；派回後約 3 秒 tx 音軌出現、B 自動切回譯音。`TRANSLATOR_AGENT_NAME` 移到 `src/lib/config.ts`（token API 與 e2e 共用）。
- **e2e**（`tests/e2e/translation.spec.ts`，約 32 秒）：A 用獨立的 Chrome，假麥克風播放 macOS `say -v Meijia`（台灣中文）念的一段話（`fakeAudio.ts` 的 `writeSpokenWav`）；B、C 用設定檔的 Chrome、會前預覽關麥克風、開 `?debug=1`。驗證：B 只訂閱 `tx:A:ja` 且聽得到聲音、A 格子「翻譯自中文」與說話亮框；C 只訂閱 A 原聲；Agent 移出 → B 5 秒內 fallback＋「無法翻譯」＋改訂閱原聲；派回 Agent → 自動切回；A 改日文 → B 聽原聲、標籤消失、Agent 關掉 `tx:A:ja`；B 重新整理再加入仍是日文。新輔助函式：`chooseLanguage`、`turnOffPreJoinMic`、`debugSpeaker`、`removeAgentFromRoom`、`dispatchTranslator`、`agentTrackNames`（`listParticipants` 多回傳 `trackNames`）。
- 開始這個階段時，前一個對話的 `pnpm run dev`（含舊 Agent）還在跑、佔用 3000 埠；已先停掉，再用 Code 分頁預覽啟動新的。
- 使用者親自驗收（2026-11-10，Chrome 一般／無痕／訪客三個視窗，只有 A 開麥克風）：6 項都通過。第 5 項用 LiveKit 管理 API 把 Agent 移出會議 → B 改聽原聲並顯示「無法翻譯」；派回後約 2 秒 tx 音軌重新出現、約 6 秒開始有日文譯音，B 自動切回。
- 檔案（階段 3 新增或大改）：
  | 路徑 | 內容 |
  |---|---|
  | `src/lib/listening.ts`（＋test） | 聽音規則、訂閱判斷、講者標籤、tx 名稱解析（純函式） |
  | `src/components/room/useTranslationRouting.ts` | 改寫範例的路由 hook：房間事件 → 聽音規則 → 套用訂閱，提供標籤與除錯面板用的狀態 |
  | `src/components/room/useLangAttribute.ts` | 把 lang 寫進 participant attributes |
  | `src/components/room/DebugPanel.tsx` | `?debug=1` 除錯面板 |
  | `src/components/room/Room.tsx`、`VideoGrid.tsx`、`ParticipantTile.tsx` | 接上語言、路由、講者標籤 |
  | `src/components/meeting/connectToMeeting.ts` | `autoSubscribe: false` |
  | `src/lib/translationLanguages.ts`、`storage.ts`、`hooks.ts`（`useDebugMode`）、`strings.ts`、`config.ts` | 語言清單、`yiqi.lang`、除錯模式、文字、Agent 名稱 |
  | `translator/src/config.py`、`session.py`、`router.py`、`agent.py` | 模型讀環境變數、echo＝true、語言清單、router 規則 |
  | `translator/tests/test_router.py`、`test_session.py` | Agent 單元測試 |
  | `tests/e2e/translation.spec.ts`、`helpers.ts`、`fakeAudio.ts` | 三人翻譯端對端測試 |

### 翻譯字幕（階段 4，2026-11-10）
- **官方文件（2026-11-10 讀，網址已搬到 aistudio.google.com，見「參考文件」）**：
  - Live API 參考：`inputAudioTranscription`、`outputAudioTranscription` 是 setup（BidiGenerateContentSetup）的欄位，值是 AudioTranscriptionConfig（`{}` 就好；可選的 `languageCodes[]` 是語言提示，沒填＝自動偵測，我們不填）。
  - Live Translate 指南的 setup 範例把兩個轉錄設定放在 `generationConfig` 裡 —— **實測 v1beta WebSocket 會拒絕**：close 1007「Unknown name "inputAudioTranscription" at 'setup.generation_config': Cannot find field」。所以放在 setup 最外層（和範例的 `outputAudioTranscription` 同一層）。
  - 伺服器訊息：`serverContent.inputTranscription`＝講者原話的轉錄 `{ text, languageCode, startOffset?, endOffset? }`，「和其他訊息分開送、不保證順序」；`outputTranscription` 同格式（譯文）；另有 `interimInputTranscription`（說話中的低延遲轉錄，我們不用）。
  - 已知限制（官方）：重口音、相近語言（西班牙文／葡萄牙文）、快速切換語言時，語言偵測可能不準（只影響輸入轉錄＝原文語言標示，譯文不受影響）。
- **實測（暫存腳本直接連 Gemini，macOS `say` 合成語音，16 kHz、每次 100 ms）**：
  - 偵測到的語言是主要代碼：台灣中文（Meijia）→ `zh`（不是 zh-Hant／zh-TW）、英文 → `en`、日文 → `ja`；`outputTranscription.languageCode`＝目標語言（`ja`、`en`、`zh-Hant`）。前端用代碼第一段對照名稱，`zh` → 中文。
  - 每段輸入轉錄比對應的譯文早約 0.15–0.35 秒到；講者中途改說英文，第一段英文的 languageCode 就變成 `en`。
  - 譯文片段：英文片段前面自帶空格（`" today we're going to discuss"`），中文、日文不加空格 → 原樣接起來就對（範例前端先 trim 再用空格接，中日文會多出空格）。一個片段可能結束一句又開始下一句（`"合います。まず"`）。
  - **Live Translate 從不送 `turnComplete`**（說完後送 20 秒靜音也沒有）：範例靠它送 final，所以範例的字幕永遠不會換段。講者停下來約 1 秒後，Gemini 開始每 1–2 秒送一則**沒有 text、只有 languageCode** 的 input／outputTranscription。另外約每 1.5 秒有一則 `sessionResumptionUpdate`（目前忽略，階段 5 處理連線時可用）、偶爾有空的 `serverContent: {}`。
- **Agent（`translator/src/captions.py`，`session.py` 呼叫）**：
  - 每段 outputTranscription 照句尾切開：全形 。！？ 一出現就是句尾；半形 . ! ? 要後面接空白或片段結尾才算（`3.5`、`2.0` 不會切）；句尾後面的引號、括號（」』）"' 等）留在同一句。結束一句的那則 final="true"（帶著文字），其餘 final="false"。
  - 講者停頓（沒有 text 的 outputTranscription）、`turnComplete`（萬一以後有）、這條翻譯關閉時：如果有還沒結束的句子，送一則空字串 final="true"（只送一次）。
  - 沒有進行中的句子時，只有空白或標點的片段不送（不會開出只有「。」的一段）。
  - `source_lang`＝最近一次 inputTranscription 的 languageCode（只用語言，原話文字不用也不記 log）；還沒偵測到時不帶這個 attribute。偵測到或改變時 log：`detected source language for <講者> -> ja: zh`。
  - setup 訊息多了 `"inputAudioTranscription": {}`（`build_setup_payload`）。
- **瀏覽器收到的送出者**：Agent 用 `stream_text(sender_identity=講者)` 送字幕，瀏覽器 `registerTextStreamHandler` 收到的 `participantInfo.identity` 就是**講者本人**（不是 Agent；實測）。前端只採用「送出者是 Agent，或送出者＝source_identity」的字幕（`isTrustedCaptionSender`）。
- **前端**：
  - `useTranslatedCaptions`（`src/components/room/`）：會議室畫面出現時用 `room.registerTextStreamHandler("lk.translation")` 收字幕（同一個 Room、同一個 topic 只能註冊一個，重複註冊會丟錯誤；畫面消失或換語言時註銷）。不用 components-react 的 `useTextStream`：它把整場會議的訊息都留在記憶體裡、每次重算。每則訊息 `readAll()` 後：解析 → 檢查送出者 → 過濾 → 接進段落 → 只留最近 3 段。換語言時換一個新的 store（字幕清空）。開發模式（React StrictMode）先註冊、註銷、再註冊，實測沒有錯誤或警告。
  - 過濾（`src/lib/captions.ts` 的 `shouldShowCaption`）：我選原文 → 不顯示；`target_lang`≠我的語言 → 不顯示；講者是我自己 → 不顯示；**我現在沒在聽這位講者的 AI 譯音（聽音規則不是 translation）→ 不顯示**。最後這條讓「字幕只跟著 AI 譯音出現」：例如講者改成和我同語言時，Agent 那條翻譯還會多開 10 秒（寬限）繼續送字幕，這時我已改聽原聲，字幕不顯示（e2e 確認畫面 6 秒都沒變）。
  - 分段（`appendCaption`）：同一位講者有還沒結束的段落 → 文字原樣接上；沒有 → 新的一段（去掉開頭空格；只有空白、標點或空的結束標記不開新段）；final → 這段結束；超過 3 段丟最舊的。兩位講者同時說話時各自接在自己的段落。段落的原文語言＝這段第一個帶 `source_lang` 的訊息（之後不變，名字列不會跳）。不再聽某位講者的 AI 譯音時（改聽原聲、備援、離開），他還沒結束的那段立即結束（`finishSegmentsNotTranslating`）。
  - 名字列（`captionSpeakerLabel`）：「名字（原文語言：中文）」，沒有原文語言或對不到名稱時只顯示名字；名字取自這段開始時的參與者名字。頭像用名字當顏色種子（和視訊格子同一個顏色）。
  - 講者標籤「翻譯自Z」：Z＝這位講者最近一次偵測到的語言（`rememberSourceLang`），從第一段字幕到達前顯示「翻譯中」；我換語言後也會先回到「翻譯中」，直到講者再開口。
  - 字幕區（`CaptionsArea`，外觀沿用階段 1，和 ref-08／ref-09 比對過）：lang≠原文時一直顯示（還沒有字幕也保留位置，視訊區不會跳動）；有新字幕就捲到最下面。測試用屬性：`data-testid="captions-area"`、每段 `caption-segment`（`data-segment-id`、`data-speaker-identity`、`data-source-lang`、`data-final`）、名字列 `caption-speaker`、字幕 `caption-text`。
- **e2e**（`tests/e2e/translation.spec.ts` 加上字幕，約 1.2 分鐘）：B 的視窗設成 1280×640（3 段字幕一定超出字幕區，才驗得到自動捲動）；每 0.2 秒記錄字幕區 24 秒（`startCaptionRecorder`）→ 最多 3 段且看過超過 3 段、同一段文字逐步變長、除了最後一段其他都已結束、結束的句子以 。！？ 結尾且 8 成以上有日文假名、名字列都是「說中文的小美（原文語言：中文）」、超出高度時 8 成以上的取樣停在最下面；C（原文）沒有字幕區；B 改選繁體中文 → 字幕清空、8 秒內沒有字幕、聽原聲，改回日文 → 字幕恢復；A 改選日文 → B 的字幕 6 秒不變、全部已結束。翻譯測試用到約 1.5 分鐘的 Gemini 翻譯（免費額度）。
- 截圖比對（暫存腳本，沒進專案）：1280×800、1920×1080 的會議室字幕區和 ref-08／ref-09 版面一致（視訊區上縮、字幕置中、頭像＋灰色名字列＋白色大字、超出時捲到最新一段）。
- 開始這個階段時，前一個對話的 `pnpm run dev`（含舊版 Agent）還在跑；已先停掉，再用 Code 分頁預覽啟動新的（Agent 才會用到新的程式）。
- ruff 的 RUF001 會把全形 ！？） 和彎引號當成「長得像半形的可疑字元」：斷句規則本來就要處理它們，所以 `captions.py` 那兩行常數與測試的兩行用 `# noqa: RUF001`，其他註解改寫成不用全形標點。
- 使用者親自驗收（2026-11-10）：4 項驗收標準都通過。
- 檔案（階段 4 新增或大改）：
  | 路徑 | 內容 |
  |---|---|
  | `translator/src/captions.py`（＋`tests/test_captions.py`） | 斷句、停頓、偵測語言（純邏輯） |
  | `translator/src/session.py`（＋`tests/test_session.py`） | 開輸入轉錄、送 `source_lang`、照 captions.py 送 final；用實測的 Gemini 訊息順序模擬整條流程 |
  | `src/lib/captions.ts`（＋test） | 字幕解析、送出者檢查、過濾、分段、名字列、講者最近的原文語言 |
  | `src/components/room/useTranslatedCaptions.ts` | 收 lk.translation、套用規則，提供字幕段落與「翻譯自Z」用的語言 |
  | `src/components/room/CaptionsArea.tsx`、`Room.tsx` | 真的字幕；標籤改用偵測結果 |
  | `src/lib/listening.ts`（＋test） | `translationChipFor` 的第二個參數改成偵測到的語言 |
  | `tests/e2e/translation.spec.ts`、`helpers.ts` | 字幕端對端測試 |
  | 刪除 `src/components/room/fakeData.ts`（＋test）、`example/CaptionsSidebar.tsx` | 假字幕與範例字幕側欄 |

### 範例和本規格的差異
- 已處理：介面、字型、會前頁選語言、sessionStorage（階段 1、2）；語言清單換成 13 種 BCP-47 並和 translator/ 對齊、刪除 `languages.ts`、`GEMINI_MODEL` 讀環境變數、`echoTargetLanguage` 改 true、router 翻譯 lang＝none 的講者、路由 hook 照「語言規則」改寫並接到會議室（階段 3）；開 inputAudioTranscription、字幕加 `source_lang`、`final` 改成一句一段、字幕側欄換成新的字幕區（階段 4）。
- 留給階段 5（範例原本的寫法）：Gemini 連線時間上限／GoAway、額度用完或金鑰錯誤時停止翻譯、每 10 ms 送一次音訊（見已知問題）。

## 進度
目前階段：5（尚未開始）

| 階段 | 內容 | 狀態 | 完成日 | 備註 |
|---|---|---|---|---|
| 0 | 環境與官方範例跑起來 | 完成 | 2026-11-10 | commit `stage 0: base on official example`（上游基準 de69b2e）；自動測試 zh→ja 譯音＋字幕通過；使用者親自驗收通過（2026-11-10） |
| 1 | Meet 風格介面（靜態畫面） | 完成 | 2026-11-10 | commit `stage 1: static UI`；7 項驗收標準自動檢查通過（72 項互動／截圖檢查、92 個前端單元測試）；1280×800、1920×1080 與 11 張參考截圖並排比對；使用者親自驗收通過（2026-11-10） |
| 2 | 接上真的視訊 | 完成 | 2026-11-10 | commit `stage 2: real video`；7 項驗收標準自動檢查通過（`pnpm test:e2e` 5 個端對端測試：兩人通話全流程含斷線重連、拒絕權限、token API、加入失敗；116 個前端單元測試）；範例頁面已刪除；使用者親自驗收通過（2026-11-10） |
| 3 | 語言選擇與 AI 翻譯語音 | 完成 | 2026-11-10 | commit `stage 3: language and AI voice`；6 項驗收標準自動檢查通過（`pnpm test:e2e` 6 個端對端測試，含三人翻譯：B 只聽日文譯音、C 聽原聲、Agent 移出 5 秒內備援＋自動切回、A 改日文、重新整理記住語言；194 個前端、34 個 Agent 單元測試）；echo 實測通過；使用者親自驗收通過（2026-11-10） |
| 4 | 翻譯字幕 | 完成 | 2026-11-10 | commit `stage 4: translated captions`；4 項驗收標準自動檢查通過（`pnpm test:e2e` 6 個端對端測試，三人翻譯測試加上字幕：B 看到「A（原文語言：中文）」＋日文字幕、逐步出現、一句一段、最多 3 段、自動捲動；C 沒有字幕區；B 改繁體中文沒有字幕、聽原聲；238 個前端、63 個 Agent 單元測試）；1280×800、1920×1080 截圖和 ref-08／ref-09 比對；使用者親自驗收通過（2026-11-10） |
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
- 2026-11-10（階段 1）：新介面與範例頁面用兩個根 layout 隔開（`src/app/(main)/` 與 `src/app/session/`），範例的首頁、layout、樣式搬到 `src/app/session/`、網址 `/session` 不變；範例會議頁面的程式一行都沒改，留著當對照，階段 2 結束時整個資料夾刪除。
- 2026-11-10（階段 1）：圖示用 Google Fonts 的 Material Symbols Outlined 圖示子集（只下載用到的十幾個圖示），不用 npm 的 material-symbols 套件（完整字型好幾 MB）。
- 2026-11-10（階段 1）：前端單元測試用 Vitest（只測純函式），指令 `pnpm test`。
- 2026-11-10（階段 1）：「我是發起人」記在 sessionStorage：只有按「發起會議」的那個分頁算發起人，貼連結進來的人（包括同一台電腦的無痕視窗）看不到準備就緒卡片；卡片每場只在發起人第一次進會議室時出現。
- 2026-11-10（階段 1）：名字每打一個字就存進 localStorage，沒按「立即加入」就重新整理也不會不見。
- 2026-11-10（階段 1）：「重新加入」直接回到會議室（和 Meet 一樣），不再經過會前預覽；會前預覽、會議室、離開頁三個畫面網址都是 `/代碼`。
- 2026-11-10（階段 1）：必要的錯誤狀態（不算新功能）：首頁輸入無法辨識的代碼時，欄位下方顯示紅字提示；網址的代碼格式不對時顯示「請檢查會議代碼」頁＋「返回主畫面」；大寫或沒有連字號的代碼自動導到標準格式。
- 2026-11-10（階段 1）：沒有新增功能或按鈕的純文字：首頁插圖下方的小標與說明、語音翻譯面板插圖下方的小標「用你偏好的語言收聽」（對應參考截圖同位置的文字）。首頁插圖的對話泡泡用「你好」⇄「Hello」表示翻譯，是畫面上除了「Beta」和假資料以外唯一的英文。
- 2026-11-10（階段 1）：會議室的兩個側邊面板（語音翻譯、會議詳細資料）同時只開一個；鏡頭關閉的格子用頭像顏色調暗當底色（參考 ref-10 的紫色小格）。
- 2026-11-10（階段 1）：favicon 換成自己的 logo（`src/app/icon.svg`＋`favicon.ico`）；`next.config.ts` 關掉開發小圖示（`devIndicators: false`）。
- 2026-11-10（階段 2）：token API 改用 POST＋JSON（名字不出現在網址與伺服器存取紀錄），identity 由伺服器產生隨機 UUID（瀏覽器不能指定，別人無法用同一個 identity 把人擠出會議）；派送 Agent、上限、有效時間、權限沿用範例。
- 2026-11-10（階段 2）：照 LiveKit 文件建議用 `RoomContext.Provider`＋自己建立的 `Room`（不用 `LiveKitRoom`）；按按鈕時才連線，連上後才進會議室。會前預覽的鏡頭／麥克風在加入時先關掉，進房再由 LiveKit 依同樣的裝置開啟（照 LiveKit 官方 meet 範例）。
- 2026-11-10（階段 2）：指定裝置一律用 exact（實測只寫 deviceId 時 Chrome 會開錯鏡頭）。
- 2026-11-10（階段 2）：會前預覽的麥克風／鏡頭開關與三個裝置都記在 localStorage（`yiqi.mediaPrefs`）；會議室裡的開關不改這個預設；「重新加入」沿用離開前的開關狀態。
- 2026-11-10（階段 2）：只有自己在會議裡時，自己的畫面放大在中間（同 Meet，ref-04 的準備就緒卡片也是疊在自己的畫面上）；有其他人時照階段 1：遠端格子＋自己在右下。自己的畫面左右鏡像。
- 2026-11-10（階段 2）：必要的錯誤狀態（照階段 1 的原則，不算新功能、沒有新增功能按鈕）：會前預覽的鏡頭／麥克風問題說明（沒權限、找不到、被占用、其他，含重試方法；按預覽上的按鈕重試，網站權限改成允許時自動重試）；加入失敗的原因（會前預覽「立即加入」下方、離開頁「重新加入」下方）；會議室提示：重新連線中／已重新連線、麥克風或鏡頭打不開、瀏覽器擋下聲音時的「播放聲音」（取代範例的 StartAudio，否則可能聽不到別人）；非自己掛斷時離開頁多一行說明；喇叭不能選時顯示「系統預設」。
- 2026-11-10（階段 2）：語音翻譯面板維持階段 1 的樣子（選的語言只存在畫面、字幕區仍是假字幕、不顯示「翻譯自Z」），階段 3 接上 attributes 與譯音、階段 4 換成真的字幕。
- 2026-11-10（階段 2）：範例保留的翻譯路由 hook 與字幕側欄搬到 `src/components/room/example/`（內容沒改）；移除用不到的 @livekit/components-styles。
- 2026-11-10（階段 2）：端對端測試用 @playwright/test＋本機的 Google Chrome（不下載瀏覽器），連真的 LiveKit Cloud 與本機 Agent，放在 `tests/e2e`，指令 `pnpm test:e2e`。
- 2026-11-10（階段 3，計畫經使用者核准）：「翻譯自Z」的 Z 先用講者自己選的 lang（A 選繁體中文 →「翻譯自中文」；講者選原文或不認得 →「翻譯中」）；偵測講者實際說的語言要開輸入轉錄，屬於階段 4，到時改用偵測結果。
- 2026-11-10（階段 3，計畫經使用者核准）：字幕區照原計畫維持階段 1 的假字幕，階段 4 才換成真字幕。
- 2026-11-10（階段 3）：連線關掉自動訂閱（`autoSubscribe: false`），要聽哪條聲音全由聽音規則決定：自動訂閱會先收到所有聲音再取消，可能漏出原聲，也會先收到所有語言的 tx 音軌。
- 2026-11-10（階段 3）：Agent 的 router：講者 lang＝none、沒設定或不認得都當原文，翻成所有聽者要的語言（規格「聽者 X、講者原文 → AI 譯音」）；聽者只算支援語言清單內的值（壞值不會開 Gemini 連線）；忽略其他 Agent（避免互翻）。
- 2026-11-10（階段 3）：備援細節：Agent 不在房間 → 立刻改播原聲；Agent 在但沒有 tx → 從講者開口算 5 秒（停頓不重算）；備援維持到 tx 出現才切回；換語言重新計時。等譯音的那幾秒不播任何聲音、也不顯示標籤（標籤只在「正在播 AI 譯音」與「無法翻譯」時出現）。
- 2026-11-10（階段 3）：lang 在進房後用 `setAttributes` 寫入（照範例，不放進 token），改語言、重新連線後再寫一次；會議室畫面出現時讀一次記住的語言，別的分頁改語言不影響進行中的會議。
- 2026-11-10（階段 3）：驗收「暫停翻譯 Agent」的做法：用 LiveKit 的管理 API／`lk` 指令把 Agent 移出那場會議（效果等同 Agent 停止，網站與其他會議不受影響），之後用 `lk dispatch create` 派回來，看自動切回。
- 2026-11-10（階段 3）：「無法翻譯」標籤沿用「翻譯自Z」的膠囊樣式，圖示改成淺紅底（和關閉中的麥克風同色系）；不新增圖示。
- 2026-11-10（階段 3）：e2e 的說話者用 macOS `say` 合成的中文語音（獨立 Chrome 的假麥克風），會用到少量 Gemini 免費額度。
- 2026-11-10（階段 4）：字幕的 `final` 由 Agent 決定為「一句話結束」：譯文出現句尾的句號／問號／驚嘆號（一個片段裡句子結束又開始下一句時切成兩則），或講者停頓（Gemini 送沒有文字的轉錄）。原因：Live Translate 從不送範例依賴的 `turnComplete`（實測），照原寫法字幕永遠不換段；這樣字幕區一句一段，符合「一句結束後換新一段」。
- 2026-11-10（階段 4）：`inputAudioTranscription` 放在 setup 最外層（API 參考的位置、和範例的 `outputAudioTranscription` 同層）；Live Translate 指南範例放在 `generationConfig` 裡的寫法會被 Gemini 拒絕（實測 1007）。
- 2026-11-10（階段 4）：字幕除了「target_lang＝我的語言、不是自己、我沒選原文」，還要「我正在聽這位講者的 AI 譯音」才顯示（照聽音規則），落實「字幕只跟著 AI 譯音出現」：Agent 寬限期間（講者改成和我同語言後的 10 秒）、備援改播原聲時都不出字幕。
- 2026-11-10（階段 4）：換語言時字幕清空（只顯示新語言的字幕）；講者改聽原聲或離開時，已經出現的字幕保留（最多 3 段），只是把他還沒結束的那段結束掉。
- 2026-11-10（階段 4）：「翻譯自Z」改用偵測結果：Z＝講者最近一次偵測到的語言，還沒偵測到時「翻譯中」（照階段 3 的決定）；字幕名字列的原文語言用那一段第一個偵測結果，句子進行中不會跳動。
- 2026-11-10（階段 4）：字幕自己註冊 lk.translation 的接收函式、只保留最近 3 段，不用 components-react 的 `useTextStream`（它把整場會議的訊息都留著、每次重算，長時間會議會越來越慢）。
- 2026-11-10（階段 4）：只採用「送出者是 Agent，或送出者就是講者本人」的字幕（Agent 代講者送出時瀏覽器看到的送出者就是講者），避免有人用別人的名義送字幕；不是新功能。
- 2026-11-10（階段 4）：字幕區在 lang≠原文時一直保留（還沒有字幕也一樣），視訊區不會隨字幕出現／消失而跳動；字幕頭像用名字當顏色種子，和視訊格子同色。
- 2026-11-10（階段 4）：e2e 的字幕檢查放在階段 3 的三人翻譯測試裡（同一場會議、同一段中文語音），不另外開一場，少用 Gemini 額度與時間。

## 已知問題
- 翻譯 Agent 離開房間後（被移出、程式重啟），這場會議不會自己找回 Agent（token 的派送只在房間建立時生效）：要等大家都離開、房間關閉後重新開始，或用 `lk dispatch create --room <代碼> --agent-name gemini-translator` 派回 → 階段 5 評估要不要自動補派送。
- tx 音軌在 Gemini 連線出錯時仍然存在（範例先發布音軌再連 Gemini，失敗就退避重試），這時聽者聽到的是沒聲音、不會走備援 → 階段 5「額度用完或金鑰錯誤時停止該組翻譯」處理。
- Agent 程式當掉（不是正常結束）時，LiveKit 可能還會保留它一段時間，tx 音軌還在但沒聲音，備援要等伺服器把它移除才會啟動（沒有實測時間）→ 階段 5。
- 範例每 10 ms 就送一則音訊給 Gemini（每條翻譯每秒 100 則 WebSocket 訊息），官方建議每次送 100 ms → 階段 5 評估。
- 會議剛開始、翻譯 Agent 還沒進房的 2–5 秒內就加入並選了語言的人，會短暫看到「無法翻譯」並聽原聲（符合規則：Agent 不在房間），Agent 的 tx 出現後自動切回。
- 同一個 Chrome 設定檔的視窗共用 localStorage（記住的名字與語言）；三人測試請用一般視窗、無痕視窗、訪客視窗各一個。
- 字幕一句一段靠 Gemini 的標點與講者停頓：Gemini 有時把好幾句用「、」連成一句、講者又一直沒停頓時，一段會很長（字幕區照樣捲到最新的字）；英文縮寫的句點（例如 `Mr. Smith`）會被當成句尾，換成新的一段（只影響分段，不影響內容）。
- 原文語言偵測可能不準（官方已知限制：重口音、相近語言、快速換語言）；講者剛換語言的那一兩個片段可能還標著前一種語言（輸入轉錄和譯文不保證順序）。名字列用每段第一個偵測結果，下一句就會更正。
- 我換語言後，「翻譯自Z」會先顯示「翻譯中」，等講者再開口、有新字幕才顯示語言。
- （照規則，不是錯誤）我加入或換語言之前說過的話不會補上字幕：字幕從我開始聽那位講者的 AI 譯音才出現，換語言時舊字幕清空。
- LiveKit 伺服器是不是只讓 Agent 用別人的名義送資料（一般參與者的送出者會不會被改回他自己）沒有實測；前端已經擋掉「送出者既不是 Agent、也不是講者」的字幕，階段 5 安全檢查時再確認。
- 開 echo（`echoTargetLanguage: true`）時，講者說的已經是目標語言的部分，背景噪音可能讓譯音有雜音（官方已知限制）。
- 每場最多 8 人的上限（token 的 RoomConfiguration，沿用範例）在 LiveKit Cloud 實測沒有擋人（見「已確認的細節」階段 2），「這場會議已滿」的提示也還沒真的出現過 → 階段 5 安全／穩定性檢查時確認，必要時在 token API 先查房間人數。
- 網路「看起來連著但其實不通」（例如 Wi-Fi 有連上但沒有網路）時，瀏覽器不會發出 offline 事件，要等 LiveKit 約 15 秒後才顯示「正在重新連線」→ 階段 5 處理網路中斷時再改善。
- 會前預覽沒有麥克風音量指示（規格沒有），要確認麥克風有沒有收到聲音，請進會議後由另一個視窗聽。
- Code 分頁的預覽窗格不允許使用鏡頭／麥克風，在那裡只會看到「無法使用鏡頭和麥克風」的說明；親自測試請用自己的 Chrome。
- `pnpm test:e2e` 會連真的 LiveKit Cloud 並派送本機 Agent，每跑一次約用掉幾分鐘的免費參與者分鐘數；翻譯＋字幕測試另外用到約 1.5 分鐘的 Gemini 翻譯（免費額度）。
- 圖示字型從 Google Fonts 載入：網路很慢時，圖示會先空白一下（最多約 3 秒）才出現。
- Agent 把 Gemini 金鑰放在 WebSocket 網址的 `?key=`；萬一錯誤訊息帶出網址，金鑰可能出現在 log（工作規則 4）。階段 5 安全檢查時確認，必要時改用 header 傳金鑰。
- `pnpm install` 會提示「Ignored build scripts: unrs-resolver」（pnpm 10 預設擋套件的安裝腳本），目前 lint 與 build 不受影響。

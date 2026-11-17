# CLAUDE.md — 譯起開會（多語言視訊會議）

> 本專案的規格與進度都在這份檔案。每次開始工作先讀完；每完成一個階段就更新「進度」。
> 規格版本：2026-11-10 第 2 版（翻譯語音改用 Gemini 3.5 Live Translate，已與使用者確認）；2026-11-14 介面改版（「墨紙」風格，不再仿照 Google Meet，見「介面規格」）

## 一句話
網頁版視訊會議（介面是自己的「墨紙」風格；2026-11-14 以前仿照 Google Meet）：每位參與者選一種語言（或「原文」），別人說外語時，就聽到 Gemini 3.5 Live Translate 保留講者語調與音色的 AI 譯音，並看到同步字幕。

## 專案基礎
以 LiveKit 官方範例 livekit-examples/gemini-live-translate（MIT 授權）為底：Next.js 前端＋Python 翻譯 Agent。
保留它的翻譯核心（Agent 的 router、Gemini session、音訊管線，token API 的 Agent 派送），把前端換成自己的介面（階段 1–6 是 Meet 風格，2026-11-14 改成「墨紙」風格），並依本規格調整。範例的程式碼是第一手參考：改之前先讀懂。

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
- 會議室：視訊格子、說話中亮框、靜音圖示、自己的小畫面（右下）、上方細列（會議代碼、時間）、底部工具列（麥克風、鏡頭、翻譯、掛斷、會議詳細資料）。翻譯 Agent 不顯示格子。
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
- 原文語言 Z（字幕名字列與「翻譯自Z」）＝**講者自己選的語言**；講者選原文（或還沒設定）時才用 Live Translate 輸入轉錄偵測到的語言：同一位講者翻成各種語言的翻譯共用同一個結果（最近 8 秒偵測到最多次的語言），所以每位聽者看到的一樣，還沒偵測到時名字列只顯示名字。（2026-11-11 與使用者確認。兩次親自驗收發現 Gemini 的偵測在真人聲音上常判錯、每條翻譯判斷又不一樣：先是「翻譯自越南文」，改成多數決＋只採用會議裡的語言後變成只顯示「翻譯中」。代價：講者臨時改說別的語言時標示不會跟著變，翻譯本身照常。）
- 備援：該翻譯的講者**麥克風開著**、但 5 秒內沒有對應的 tx 音軌，或 Agent 不在房間 → 改播原聲，格子顯示「無法翻譯」；tx 音軌出現後自動切回。還沒滿 5 秒講者就關麥克風 → 這次不算（再開時重新計時）；已經備援的維持到 tx 出現（講者靜音再開也不用重等）。看麥克風而不是「講者正在說話」：LiveKit 只把「誰在說話」告訴有訂閱那個人任何一條影音的人，等譯音的人不訂閱講者原聲，講者又關著鏡頭時完全收不到（2026-11-11 使用者兩次親自驗收：金鑰改錯後沒有原聲、也沒有「無法翻譯」）。
- Gemini 出錯（金鑰錯誤、沒權限、模型不存在、額度用完 429，或連線中斷超過 5 秒）時，Agent 撤下那組 tx 音軌並在 log 記下原因，聽者照上一條備援改播原聲（講者麥克風開著 5 秒；講者靜音後 Agent 關掉的 tx 不算，因為麥克風關著）；連線恢復或金鑰改好後重新發布 tx，聽者自動切回（階段 5）。
- 翻譯 Agent 意外離開會議（程式重啟、跑 Agent 的電腦斷網太久）時，網站發現 Agent 不在房間約 10 秒，就請伺服器把它派回來（`POST /api/translator`，只給會議中的人用）；這段時間照備援規則播原聲並顯示「無法翻譯」（階段 5，2026-11-11 與使用者確認）。
- 正在播某講者的 AI 譯音時，他的格子右上顯示「翻譯自Z」（不知道 Z 時顯示「翻譯中」），對應影片的 Translating from English。Z 同上一條：講者自己選的語言（譯音一開始播就顯示，不必等字幕）；講者選原文時用偵測結果，還沒偵測到顯示「翻譯中」。（階段 3 用講者選的 lang、階段 4 改成只看偵測結果，2026-11-11 改成現在這樣。）
- 每場最多 8 人（沿用範例）。LiveKit 的房間上限實測沒有作用，階段 5 起由 token API 先查房間裡的人數（不算翻譯 Agent），滿了就不發 token，會前預覽顯示「這場會議已滿」。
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
- 音訊：講者聲音 16kHz PCM 進、24kHz 譯音出，發布成 `tx:<講者 identity>:<lang>` 音軌；講者有聲音時才把音訊送給 Gemini（開頭多送一小段；說完後繼續送到 Gemini 把這段譯音講完，才通知 Gemini 這段結束），之後安靜時不送，省額度與費用（階段 5，2026-11-11 與使用者確認：長測 6 組同時翻譯會碰到免費額度的每分鐘上限；同日親自驗收後改成等譯音講完才停，原因見「已確認的細節」）；字幕走 `lk.translation` 文字串流（attributes：`target_lang`、`source_identity`、`final`（一句話結束：句尾的句號／問號／驚嘆號，或講者停頓）、`source_lang`（原文語言 Z，見「語言規則」））。
- 部署：網站放 Vercel（Hobby 免費方案）；Agent 放 LiveKit Cloud Agents（`lk agent create` / `lk agent deploy`）。階段 6（2026-11-12）上線：正式網址 **https://yiqi-kaihui.vercel.app**（Vercel 專案 `yiqi-kaihui`）；翻譯 Agent `CA_2M4y27Dpuzs2`（LiveKit 專案 `shixunhuiyifanyixitong`，地區 ap-south＝印度孟買）。改版方法見「常用指令」，細節見「已確認的細節」的「部署上線」。
- 瀏覽器：翻譯在雲端進行，桌機與手機的主流瀏覽器都能聽到譯音。

資料流：
```
說話的人麥克風 → LiveKit（原聲音軌）→ 翻譯 Agent ⇄ Gemini 3.5 Live Translate
翻譯 Agent → LiveKit：tx:<講者>:<語言> 音軌＋ lk.translation 字幕
聽的人：依語言規則訂閱原聲或 tx 音軌；字幕只顯示 target_lang＝自己語言的部分
網站（Vercel）只發 token（含派送 Agent）與叫回 Agent（/api/translator），不經手聲音；Gemini 金鑰只在 Agent
```

### LiveKit 約定
- 房間名稱＝會議代碼；identity＝隨機 UUID；name＝使用者輸入的名字。
- participant attributes：`lang`（沿用範例）。
- token 權限：發布影音、訂閱、更新自己的 attributes；有效時間沿用範例（4 小時）；token 內派送翻譯 Agent（照範例的 RoomAgentDispatch）。
- 階段 5：Agent 不在房間時由網頁請 `POST /api/translator` 重新派送（帶自己的 token）；翻譯 Agent 的 participant attribute 多一個 `yiqi.translator=1`（重複 Agent 檢查用）；token API 先查人數，滿 8 人回 409。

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
階段 5 起，Agent 每 2 秒重讀一次 `translator/.env.local` 的 `GEMINI_API_KEY`／`GEMINI_MODEL`，改了就用新設定重新連 Gemini（不用重開 Agent）；部署到 LiveKit Cloud 時沒有這個檔，改用 secrets（環境變數）。

正式環境（階段 6）：網站的 3 個 LiveKit 變數存在 Vercel 專案的環境變數（類型 Secret、Production＋Preview，值看不到）；雲端 Agent 的 `GEMINI_API_KEY` 存在 LiveKit Cloud 的 agent secrets（`lk agent create --secrets-file .env.local` 時上傳；LiveKit 的 3 個變數由 LiveKit Cloud 自動提供，不能設成 secrets）。**改本機的 `.env.local` 不會影響正式網站與雲端 Agent**（雲端 Agent 不會重讀檔案）：換 Gemini 金鑰要 `cd translator && lk agent update-secrets --secrets-file .env.local`（Agent 會滾動重啟）；要改模型就在 secrets 加 `GEMINI_MODEL`；換 LiveKit 金鑰要更新 Vercel 的環境變數（`vercel env update`）再重新部署網站，雲端 Agent 不用改。

### 常用指令
在專案根目錄執行（階段 0 實測確認，2026-11-10）：

| 用途 | 指令 | 最近結果 |
|---|---|---|
| 安裝兩邊套件、建立 .env.local 範本 | `pnpm run setup`（已有的 .env.local 不會被覆蓋） | 正常（階段 0）；livekit-client 的修正檔由 pnpm 自動套用（`pnpm-workspace.yaml`） |
| 同時跑網站＋翻譯 Agent | `pnpm run dev`（http://localhost:3000；Code 分頁預覽用 `.claude/launch.json` 的 `dev`） | 正常 |
| 只跑網站／只跑 Agent | `pnpm run dev:web`（Code 分頁預覽用 `.claude/launch.json` 的 `web`：只開網站、不開本機 Agent，看畫面用這個）／`pnpm run dev:agent` | 只跑網站：正常（2026-11-14） |
| **前端全部測試**（單元測試＋建置＋金鑰外洩檢查＋全部端對端測試） | `pnpm test:web` | 階段 6 部署前（2026-11-12）：283 passed、建置通過、沒有外洩、15 passed（6.3 分鐘）；介面改版部署前（2026-11-14，分段跑，見「介面改版」的部署紀錄）：283 passed、建置通過、沒有外洩、15 passed |
| **Agent 全部測試**（ruff check＋ruff format --check＋pytest） | `pnpm test:agent`（或 `cd translator && uv run pytest`） | 階段 6 部署前：0 個錯誤、已排版、196 passed |
| 前端單元測試（Vitest，只測 `src/**/*.test.ts` 的純函式） | `pnpm test` | 283 passed |
| 端對端測試（Playwright＋本機 Chrome 假鏡頭／假麥克風，`tests/e2e`；連真的 LiveKit Cloud、本機 Agent 與 Gemini，網站沒在跑時自動 `pnpm run dev`） | `pnpm test:e2e` | 15 passed（6.3 分鐘，階段 6） |
| 金鑰外洩檢查（兩個 .env.local 的值＋常見格式；git 檔案、完整歷史、`.next/static`；要先 build） | `pnpm check:secrets` | 沒有找到（階段 6 部署前：164 個檔案、17 個 commit、136 個前端檔案） |
| 金鑰錯誤驗收（會暫時改動 `translator/.env.local`：備份→加一個字→還原並比對） | `pnpm test:bad-key` | 1 passed（約 1 分鐘；講者關鏡頭，翻譯進行中改錯、靜音後改錯再開麥克風兩種順序） |
| 30 分鐘長測（自己啟動網站＋Agent，先停掉 `pnpm run dev`；`LONG_TEST_MINUTES=5` 可試跑） | `pnpm test:long` | 付費層（2026-11-11）：四項都通過（說話時最久 2.8 秒沒有譯音、0 次額度錯誤），約 NT$71（見 `docs/long-test-report.md`）；免費層會有額度造成的中斷。第二次親自驗收的修正之後跑 12 分鐘（`LONG_TEST_MINUTES=12`）：四項都通過（最久 1.0 秒、6 次換線都在停頓時完成），約 NT$31。不到 30 分鐘的報告寫在 `test-results/long/`（不進 git），不會蓋掉 `docs/` 那份 |
| 建置網站 | `pnpm run build` | 通過 |
| 網站 lint／型別 | `pnpm run lint`／`pnpm exec tsc --noEmit` | 0 個錯誤 |
| Agent lint／排版 | `cd translator && uv run ruff check`／`uv run ruff format` | 0 個錯誤／已排版（全形標點那幾行用 `# noqa: RUF001`，見階段 4） |
| **重新部署網站**（Vercel；專案記在 `.vercel/`，不進 git） | `npx --yes vercel@65.14.0 deploy --prod --yes`（先跑 `pnpm test:web`） | 階段 6：約 2 分鐘（上傳 115 個檔案、Vercel 建置約 1 分鐘）→ https://yiqi-kaihui.vercel.app；2026-11-14 介面改版：116 個檔案，正常 |
| 只看會上傳哪些檔案（不部署） | `npx --yes vercel@65.14.0 deploy --dry`（加 `--json` 有完整清單） | 115 個檔案、1.6 MB；`.env.local`、`translator/` 等不上傳（`.vercelignore`） |
| **重新部署 Agent**（LiveKit Cloud；專案與 Agent ID 記在 `translator/livekit.toml`） | `cd translator && lk agent deploy`（先跑 `pnpm test:agent`） | 第一次是 `lk agent create --project shixunhuiyifanyixitong --region ap-south --secrets-file .env.local --yes .`（階段 6，建置約 2 分鐘） |
| 雲端 Agent 的狀態／紀錄 | `cd translator && lk agent status`／`lk agent logs`（紀錄會一直跟著印，要自己停）；`lk agent secrets` 只列名稱 | 階段 6：Running、ap-south；secrets 只有 `GEMINI_API_KEY`。閒置時是 Sleeping（replicas 0/1/1），這時 `lk agent logs` 看不到之前的紀錄（2026-11-18） |
| 換雲端 Agent 的 Gemini 金鑰 | `cd translator && lk agent update-secrets --secrets-file .env.local`（Agent 滾動重啟） | 尚未執行 |
| 換 Vercel 上的 LiveKit 變數 | `vercel env update <名稱> --environment production --yes`（值從 stdin 給，不要寫在指令裡），再重新部署網站 | 階段 6 用 `vercel env add … --sensitive` 建立 |
| 在另一台電腦第一次部署網站 | `npx --yes vercel@65.14.0 login`，再 `npx --yes vercel@65.14.0 link --yes --project yiqi-kaihui --scope julian-f2c3` | `link` 會在根目錄 `.env.local` 加一行 `VERCEL_OIDC_TOKEN`（網站用不到，刪掉） |

注意：Next.js 16 同一個資料夾只能有一個 `next dev`（鎖檔 `.next/dev/lock`）；開新的開發伺服器前要先停掉舊的（例如前一個對話留下的）。`next build` 可以和 `next dev` 同時跑。

注意（階段 6 起）：本機的 Agent（`pnpm run dev`、`pnpm run dev:agent`、測試自動啟動的）開著時，**正式網站的新會議也會派給本機的 Agent**（和雲端 Agent 同名，LiveKit 優先派給同地區的本機，見「部署上線」）；用完就停掉。

## 介面規格
（2026-11-14 改版，使用者要求：原本的介面太像 Google，整個換成另一種風格；**只換介面外觀與版面，功能、介面文字、流程、測試用的屬性都不變**。原本仿照的截圖還在 `docs/reference/`，現在只當「有哪些功能」的對照，不再是外觀目標。）

- 風格「墨紙」：暖色的紙（淺色頁面）與墨（會議室），朱紅印章色當品牌色，蜂蜜黃當「進行中」的重點色。形狀用圓角方形與細框線，不用圓形按鈕、膠囊按鈕與層層陰影；主要按鈕是墨色方塊加朱紅的位移陰影（像蓋印章，按下去會壓下）。
- 品牌限制：不使用 Google、Google Meet 的名稱、logo、四色標誌、官方標語與插圖；也不用 Material Design 的元件樣式、Roboto 字型與 Material Symbols 圖示。產品名「譯起開會」（暫定，可改）；logo＝朱紅印章裡的引號「」與聲波（`src/components/ui/Logo.tsx`、`src/app/icon.svg`、`favicon.ico`；2026-11-14 使用者逐頁要求拿掉後，畫面上已經沒有任何地方顯示 logo 與產品名，只剩瀏覽器分頁的小圖示與分頁標題，`Logo.tsx` 的元件目前沒有畫面在用）；插圖自己畫（SVG）、標語自己寫。
- 字型（next/font，建置時下載、和網站一起提供，瀏覽器不會連到 Google）：標題 Noto Serif TC（`font-display`）；內文 Manrope＋Noto Sans TC（`font-sans`）；會議代碼、時間、連結 JetBrains Mono（`font-mono`）。
- 圖示：自己畫的線條圖示，直接寫在頁面裡的 SVG（`src/components/ui/Icon.tsx`），不載入任何圖示字型。
- 顏色（`src/app/(main)/globals.css` 的 `@theme`，改顏色只要改這裡）：
  - 紙（淺色頁面）：背景 #f4efe6、卡片 #fffcf6、墨色文字與主要按鈕 #1c1a17、次要文字 #5c564c、框線 #d8d0c0。
  - 墨（會議室）：背景 #141210、面板與工具列 #1d1a17、按鈕 #2a2622、框線 #3b362f、文字 #f1eadc、次要文字 #b5ac9c。
  - 重點色：朱紅 #cf3f22（logo、「退出通話」）、蜂蜜黃 #f2c14e（翻譯開啟中、說話亮框、「翻譯自Z」圖示、會議室的鍵盤焦點框）、關閉中的麥克風／鏡頭按鈕深紅底 #4a211a（圖示 #ffb4a1）、錯誤文字 #b3321a、問題說明的淺朱底 #f8e1d6。
- 畫面清單：
  - 每一頁右上角都有目前時間（2026-11-14 使用者要求）：首頁、會前預覽、離開頁、找不到會議頁是同一個小方塊、同一個位置（時間・日期・星期，`src/components/home/HomeClock.tsx`，手機寬度不顯示）；會議室是上方細列右邊的時間（只有時間，沒改）。
  - 首頁 `/`：畫面正中間只有「發起會議」（墨色方塊，不做下拉選單）與下面一列「輸入會議代碼或連結」欄位＋「加入」（空白時停用）；右上角是目前時間（手機寬度不顯示）。沒有 logo、產品名、大標題、副標、插圖（2026-11-14 使用者要求拿掉）。
  - 會前預覽 `/[code]`（尚未加入時）：左邊預覽（名字在左下、麥克風／鏡頭方形按鈕在右下）；右邊「準備好加入了嗎？」、名字欄位、三個裝置選單（直排）、「立即加入」。左上角沒有 logo（2026-11-14 使用者要求拿掉），右上角是目前時間。
  - 會議室 `/[code]`（加入後）：深色背景；上方細列（左邊會議代碼、右邊時間；沒有 logo 與產品名，2026-11-14 使用者要求拿掉）；1 位遠端參與者時大畫面＋自己的小畫面在右下，多人時格子排列；名字在格子左下的小標籤；說話時蜂蜜黃亮框（LiveKit 判斷他正在說話，或我正在聽的他的 AI 譯音現在有聲音）；靜音圖示在格子右上。
  - 工具列：底部置中的浮動工具列，由左到右：麥克風、鏡頭（關閉時深紅底）、翻譯（啟用時蜂蜜黃底）、退出通話（朱紅，圖示＋文字）、會議詳細資料。（鍵盤 Tab 的順序也是這樣；`<footer>` 元素。）
  - 語音翻譯面板（右側整條的抽屜，窄螢幕時蓋在畫面上）：標題列（標題「語音翻譯」、關閉）、「用你偏好的語言收聽」、「你偏好的語言」下拉（原文＋支援語言）、耳機提示、「翻譯會導致對話延遲」。沒有 Beta 標籤與插圖（2026-11-14 使用者要求拿掉）。會議詳細資料面板同樣式。
  - 字幕區（lang ≠ none 時）：視訊區上縮，底部字幕區；每段＝頭像（名字首字＋顏色，圓角方形）、名字列（小字）、字幕（大字）；最新的一段左邊有蜂蜜黃的線，較舊的變淡；同一句分段到達時接在同一行，final 後換新一段；最多顯示最近 3 段，自動捲動。
  - 講者標籤：格子右上的小標籤「翻譯自Z」或「無法翻譯」。
  - 你的會議已準備就緒：會議室左上（上方細列下面）的紙色卡片，標題、說明、連結＋複製、關閉。
  - 提示（重新連線、裝置問題…）：工具列上方置中的紙色小方塊；字幕區開著時在字幕區上方。
  - 離開頁、找不到會議頁：置中的紙色卡片；離開頁有「你已離開會議」、「重新加入」、「返回主畫面」。右上角是目前時間。兩頁的卡片上都沒有 logo（2026-11-14 使用者要求拿掉）。
- 除錯面板：只有網址加 `?debug=1` 才顯示（開發用，不算功能）；在會議室左上、上方細列下面。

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
- macOS 27.2（Apple Silicon）。Node.js v26.13.0（Homebrew `node`）、npm 11.20.0；pnpm 由 corepack（Homebrew `corepack` 0.36.0）依 package.json 的 `packageManager: pnpm@10.18.0` 自動使用 10.18.0；uv 0.13.5；Python 3.13.17（uv 管理，`translator/.venv`，與 translator/Dockerfile 的 3.13 一致）；git 2.39.5；LiveKit CLI `lk` 2.19.4（Homebrew；階段 6 從 2.19.3 升級）；Google Chrome 157。
- 網站套件：next 16.3.8（Turbopack）、react／react-dom 19.2.4、livekit-client 2.19.0、@livekit/components-react 2.9.21、@livekit/components-styles 1.2.0、livekit-server-sdk 2.15.3、typescript 5.9.3、eslint 9.39.4。
- Agent 套件：livekit-agents 1.5.11、livekit（rtc）1.1.8、websockets 16.0、python-dotenv 1.2.2、google-genai 2.5.0（有裝，但範例沒用 SDK）。

### 範例來源與比對
- 上游 livekit-examples/gemini-live-translate commit 4fe4eac（2026-10-22）。第一個 commit（de69b2e，`stage 0: import official example`）是未修改的上游程式碼，`git diff de69b2e -- src translator` 可看我們改了什麼。
- 根目錄 AGENTS.md（範例附的 Next.js 規則）：Next.js 16 和舊版差很多，寫 Next.js 程式前先讀 `node_modules/next/dist/docs/` 的對應文件。`next dev`（16.3.8）會自動改寫裡面 `nextjs-agent-rules` 的區塊（`node_modules/next/dist/server/lib/generate-agent-files.js`），階段 5 一併 commit，之後才不會一直出現沒 commit 的變更。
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
- 階段 6 以前 LiveKit Cloud 專案沒有已部署的 Agent（`lk agent list`：No agents found），派送都到本機 `pnpm run dev` 的 Agent；本機 Agent 連到的區域是 Japan。階段 6 起雲端有同名的 Agent（`gemini-translator`，worker 在 India South）；兩個都在線時 LiveKit 派給本機（實測 8 次都是，見「部署上線」）。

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
  - 聽音規則（`src/lib/listening.ts` 的 `planListening`）：original／translation／waiting／fallback 四種狀態。Agent 不在 → 立刻 fallback；Agent 在但沒有 tx → 講者開口（`participant.isSpeaking`）開始計時，滿 5 秒 fallback；停頓不重新計時（**2026-11-11 改成看講者的麥克風**，見「第二次親自驗收後的修正」）；fallback 維持到 tx 出現（Agent 回來但 tx 還沒出現時也維持原聲）；計時以「要等的那條 tx 名稱」為 key，換語言自然重來。
  - **不訂閱講者原聲也有說話亮框**：LiveKit 的「誰在說話」是伺服器算的（SpeakersChanged）；e2e 確認 B 只訂閱 tx 時，A 的格子仍有亮框。（後來發現只在講者開著鏡頭時成立：B 至少要訂閱 A 的一條影音才收得到，見「第二次親自驗收後的修正」。）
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

### 穩定性與細節（階段 5，2026-11-11）
- **Gemini 連線管理（官方文件 2026-11-11 讀 aistudio.google.com 的 .md 版＋實測）**：
  - 文件：一條連線約 10 分鐘會被重設，之前先送 `goAway { timeLeft }`；純音訊 session 沒開 `contextWindowCompression` 時 15 分鐘上限；`sessionResumption` 讓新連線接續同一個 session（handle 在 session 結束後 2 小時內有效）；Gemini API 的 `SessionResumptionConfig` 只有 `handle`（沒有 Vertex 的 transparent／lastConsumedClientMessageIndex），所以「不漏字」要自己做。
  - 實測（暫存腳本直接連 Gemini，macOS `say` 中文語音，100 ms 一包；兩組各 17 分鐘，一組開壓縮一組不開）：
    - 金鑰放 `x-goog-api-key` header 可以用（網址不用 `?key=`）。金鑰錯誤時 WebSocket 會先連上，再以 **1007「API key not valid. Please pass a valid API key.」** 關閉（setupComplete 前）。
    - `sessionResumption: {}` 與 `contextWindowCompression: { slidingWindow: {} }`（也可帶 triggerTokens／targetTokens）都被 Live Translate 接受。`sessionResumptionUpdate { newHandle（36 字）, resumable: true }` 約每 1.3 秒一則；`usageMetadata` 每秒音訊約 25 個 token。
    - **goAway 在連線第 540 秒（9 分鐘）到，`timeLeft: "50s"`**；不理它，伺服器在 50 秒後以 **1008「Connection aborted because the client failed to close the connection after receiving a GoAway signal once the session duration…」** 斷線。之後用 handle 重連，setup 約 0.5 秒。
    - 兩組都跑滿 17 分鐘、**都沒有在 15 分鐘被切斷**（不開壓縮也一樣）；仍照文件開壓縮。
    - 舊連線還開著時，用它的 handle 開新連線也可以（兩條都正常）→ 換線用「先接新的、再放舊的」。用不存在的 handle：1008「BidiGenerateContent session not found」。
    - **譯音是不停的即時串流**：每 0.25 秒一則 `modelTurn`（250 ms、24 kHz）；沒人說話時（送靜音，或送 `audioStreamEnd` 後什麼都不送）是全 0 的靜音，照樣每 0.25 秒一則，閒置 4 分鐘連線也不會斷 → 8 秒沒訊息就當成斷線。新連線在收到第一包音訊之前什麼都不送。
    - 送 `realtimeInput.audioStreamEnd` 後，模型把手上的話翻完，之後再送音訊也照常（閒置 4 分鐘後再說話照常翻譯）。有聲音的譯音實測（最後一句話之後 0.9 秒送 audioStreamEnd）：在 audioStreamEnd 後 1.6–2.0 秒結束＝最後一句話之後 2.4–2.9 秒；長句後停 2 秒再說短句時，兩段譯音中間先有 1.5 秒靜音。（之前記的「之後約 7.8 秒內還有譯音」應該是把靜音也算進去了。）重連後一次補送 3 秒暫存音訊，約 2.1 秒後開始出譯音（正常翻譯）。
    - `usageMetadata` 只在送音訊時出現，每則都是 25＋25 token（是每段的用量，不是累計）；送 `audioStreamEnd` 後不送音訊的 60 秒內一則都沒有 → 不送音訊就不算用量（「沒聲音時不送」的依據）。33 秒音訊：輸入 800、輸出 800 token（每秒約 24＋24）。用 handle 接續（resume）後送 1 秒音訊，沒有出現額外的用量 → 換線、重連不會把之前的對話再算一次。
    - 免費層的 Live Translate 額度沒有公開數字（官方 rate limits 頁只說預覽模型限制較嚴、各帳號的數字在 AI Studio 的 rate-limit 頁）；額度錯誤的關閉原因被 WebSocket 截在 123 字內，看不到是哪一項額度。
    - **付費價格**（官方價格頁 `aistudio.google.com/docs/pricing.md`，2026-11-11 讀）：輸入每百萬 token 3.50 美元、輸出 21.00 美元；音訊每秒 25 token → 每分鐘輸入約 0.0053、輸出約 0.0315 美元，合計約 0.0368 美元。使用者 2026-11-11 開通付費 Tier 1（預付）；付費金鑰實測正常（10.3 秒聲音回報輸入 225、輸出 225 token，約 0.0055 美元）。Agent 統計 `tokens_in`／`tokens_out`（加總 `usageMetadata`），長測報告換算成費用。
    - **一條連線 120 秒沒收到任何音訊就被關**：1008「Session closed due to client inactivity.」（6 條沒送音訊的連線都在 120 秒被關）。只送 0.3 秒全 0 靜音也一樣在 120 秒被關（Gemini 對靜音完全不回應，0 則訊息）；**每 45 秒送 100 ms 靜音就不會被關**（2 條連線撐過 225 秒、由我們自己關掉）→ 計時是「多久沒收到音訊」。送過真的話之後閒置 4 分鐘也沒被關（Gemini 一直在送靜音）。
    - 舊連線還開著時，用它的 handle 開的新連線照樣翻譯：輸入改送新連線後 3.6 秒就有譯音（舊連線 10 秒後才關）→ 換線時新連線不必等舊連線關掉。
    - **長測中被額度錯誤關掉的連線，都是在那條連線開了約 5.0 分鐘時**（第四次長測 8 次，4.97–5.09 分鐘；不是每條都會、同一時間最多一條、多半是講者沒在說話的時候），15–46 秒後重連成功。用不送音訊的連線重現不了（120 秒就被 inactivity 關掉），確切是哪一項免費額度看不到。**付費層（Tier 1）同樣的長測一次都沒發生**，goAway 換線的新連線也 0 次被拒。
- **Agent 的新結構**（`translator/src/`）：
  | 檔案 | 內容 |
  |---|---|
  | `gemini_link.py`（＋`tests/test_gemini_link.py`） | 一條 WebSocket：header 帶金鑰、送 setup、等 setupComplete（10 秒逾時）、送音訊／audioStreamEnd、把伺服器訊息解析成 `ServerEvent`；錯誤分類（auth／permission／quota／model／invalid_setup／policy＝「無法翻譯的錯誤」，network／server／timeout／closed／session_not_found 會重連）；`redact()` 遮掉金鑰 |
  | `session.py`（＋`tests/test_session.py`） | 一組翻譯：連線管理、goAway 換線、斷線暫存、撤下／重新發布 tx、統計、字幕（captions.py） |
  | `metrics.py`（＋`tests/test_metrics.py`） | 講者開口→第一段譯音的延遲、各種次數、行程記憶體（psutil）、`TRANSLATOR_METRICS_FILE` 的 JSON lines |
  | `config.py`（＋`tests/test_config.py`） | `gemini_api_key()`／`gemini_model()` 每次重讀 `translator/.env.local`（檔案存在時以檔案為準，沒有檔案才用環境變數）、各項時間參數 |
  | `router.py`、`agent.py` | 講者音軌重新訂閱時換給 session、每 2 秒看金鑰／模型有沒有改、重複 Agent 檢查、每 60 秒一行 agent status |
  | `source_language.py`（＋`tests/test_source_language.py`） | 每位講者共用的原文語言偵測：最近 8 秒多數決、只採用會議裡有人選的語言（使用者親自驗收後加的） |
  | `tests/conftest.py` | 測試一律不讀真的 `.env.local` |
  - goAway：馬上用最新 handle 開新連線；講者停頓 0.6 秒（6 包安靜）時把音訊改送新連線（最晚在 timeLeft 前 2 秒），對舊連線送 audioStreamEnd，舊連線的譯音放完才關：最後一次**有聲音**的譯音之後 1.5 秒沒有新的，而且送給它的最後一句話已經過了 4.5 秒（`DRAIN_AFTER_SPEECH_SEC`，因為最後的譯音最晚在最後一句話之後 2.9 秒才到、前面還可能先靜音 1.5 秒），最多 8 秒、不超過伺服器切斷時間；譯音與字幕照順序先放舊的再放新的。tx 音軌全程不撤。
  - 意外斷線：立刻用 handle 重連（0.5→1→2→3→5 秒，之後每 5 秒），期間暫存最近 5 秒音訊、接上後先補送；5 秒內接不回就撤下 tx（聽者照備援改播原聲），接回後重新發布。
  - 無法翻譯的錯誤：撤下 tx、log 一行 ERROR（同一種錯誤之後只記 WARNING）、每 60 秒或金鑰／模型一改就重試。沒有金鑰也照常進房（同 auth 錯誤）。
  - tx 音軌改成 Gemini setupComplete 之後才發布（e2e 實測：setup 後約 0.05 秒發布）。音訊 100 ms 一包（`rtc.AudioStream(frame_size_ms=100)`）。websockets ping 改 10／10 秒。
  - Agent 參與者多一個 attribute `yiqi.translator=1`；房間裡有兩個翻譯 Agent 時，identity 較大的呼叫 `ctx.shutdown()` 離開（前端也只聽 identity 最小的）。
  - 統計：每 60 秒一行 `agent status room=… sessions=… lk_reconnects=… rss_mb=… parent_rss_mb=… tasks=…` 和每組翻譯一行（state、published、links、go_aways、drops、fatal、latency_p50）；一組翻譯結束時印出總結。e2e 實測延遲（講者開口→第一段有聲音的譯音）約 3.2–3.7 秒（改成只看有聲音的譯音之後重測）。延遲只量「一段發言的開頭」（前面安靜 2.5 秒以上）：句子之間的停頓還在播上一句的譯音，量出來不準（5 分鐘試跑用 1 秒時 p95 到 15 秒）。
  - `TRANSLATOR_METRICS_FILE`（長測用）的事件：status、latency、go_away、switch（at_pause）、drop／fatal（kind、code、Gemini 的原因 detail，已遮金鑰）、recovered、published／unpublished、lk_reconnecting／lk_reconnected、config_changed、session_closed。
  - **免費額度實測**：長測 5 分鐘試跑（3 人、同時 6 組翻譯）在第 4 分鐘左右有 2 組收到 Gemini 的額度錯誤（分類為 quota），Agent 照設計撤下這 2 組譯音、60 秒後重試；之後單一連線測試正常（不是每日上限用完）。第一次 30 分鐘長測（同樣 6 組）有 5 次 **1011「You exceeded your current quota, please check your plan and billing details…」**（每次約 61 秒後重試才恢復，聽者這段時間聽原聲），另有 4 次 goAway 換線時新連線被拒、舊連線被伺服器切斷。原因：每組翻譯原本不論有沒有人說話都在送音訊（每秒約 25 個輸入＋25 個輸出 token，17 分鐘都不會變多），6 組約每分鐘 18,000 個 token，碰到免費層每分鐘的上限。處理：講者有聲音時才送（使用者同意，見決策紀錄）；額度錯誤改成 15 → 30 → 60 秒重試（`QUOTA_RETRY_SEC`）；換線開不了新連線時每 5 秒再試，剩不到 12 秒就在停頓時自己關掉舊連線（讓它翻完）再立刻重連（`switch_retry`、`switch mode=reconnect`）。
  - **30 分鐘長測（2026-11-11，3 人 3 種語言、同時 6 組翻譯，共跑 4 次）**：
    1. 全部聲音都送：額度錯誤 5 次（每次約 61 秒才恢復）、換線時新連線被拒而失敗 4 次、聽者端延遲越來越大（p50 到 7.3 秒）。
    2. 改成有聲音才送：跑到第 8 分鐘時發現換線可能漏掉最後幾個字（見下方「換線」），停掉、修好再跑。
    3. 「沒訊息＝斷線」誤判 19 次、額度錯誤 28 次（誤判造成的重連太頻繁）→ 修好 watchdog。
    4. 記憶體 +12 MB（通過）、聽者端延遲 p50 1.5–3.0 秒／p95 3.3–5.0 秒（不再越來越大）、13 次換線都在停頓時完成、送給 Gemini 的聲音只有 30–36%、LiveKit 0 次重連；但額度錯誤 14 次（8 次是連線開滿約 5 分鐘時被關）、改播原聲 5 次、說話時最久 17 秒沒有譯音 →「翻譯沒有長時間中斷」未通過，原因是 Gemini 免費額度。
    5. **付費層（Tier 1，使用者開通）**，報告在 `docs/long-test-report.md`：**四項都通過** —— 0 次額度錯誤、0 次改播原聲、goAway 18 次全部在停頓時換線（新連線 0 次被拒）、說話時最久 2.8 秒沒有譯音、聽者端延遲 p50 1.5–3.2 秒／p95 3.5–4.3 秒、Agent 記憶體沒有增加。3 次「意外斷線」都在換線後：新連線只收到上一句結尾的靜音、Gemini 不回應，watchdog 8 秒後誤判（5 秒內接回、譯音沒撤下）→ 測完改成只在送出說話聲音後計時（見下方）。費用：輸入、輸出各 89,950 token，約 2.20 美元（約 NT$71）。
  - **沒聲音時不送**（`session.py` 的 `_pump_input`）：每 100 ms 一包算音量（RMS），≥ 250 就開始送（連同前 0.5 秒，避免吃掉第一個字），最後一包有聲音之後再送 2 秒，然後送 `audioStreamEnd`、停止送；斷線重連期間照舊暫存，接上後補送（講者在這期間說完了，補送完就送 `audioStreamEnd`）。換線時機（停頓 0.6 秒）照舊看每一包。統計：`gate_opens`（開始送的次數）、`audio_chunks_in`／`audio_chunks_sent`（`sent_ratio`＝送出比例）。
  - **「沒訊息＝斷線」只從送出說話聲音開始算**（`_serve`）：Gemini 在一條連線聽到說話之前完全不送訊息（只送靜音也不回應），所以 8 秒的判斷從「這條連線開始收到說話聲音（音量過門檻的那一包，或含說話的暫存音訊），或停了 8 秒以上又開始說」起算（`sending_since`），而且要講者在最近 4 秒內還在說話才算（說話開頭的前置音、說完的 2 秒尾巴、keepalive 都不算）。付費層長測發現：換線後新連線只收到上一句結尾的靜音，原本也會被誤判（3 次）。原本從最後一則訊息起算：講者一開口，等了很久的連線（剛開好、剛換線、剛重連）馬上被當成斷線重連 —— 第二次 30 分鐘長測（2026-11-11）因此有 19 次假斷線，重連太頻繁又引來 28 次額度錯誤（每次聽者改聽原聲 15 秒到近 3 分鐘）。
  - **安靜的講者也不能讓連線被關**：一條連線 60 秒沒送任何音訊，就送 100 ms 靜音（`GEMINI_KEEPALIVE_SEC`，統計 `keepalives`），避免 Gemini 120 秒的 inactivity 關閉；這不算「開始送音訊」（Gemini 不回應靜音，watchdog 不等它）。萬一還是被以 inactivity 關掉，當成一般斷線馬上重連、不撤下譯音（原本歸類成無法翻譯的錯誤，會撤下譯音 60 秒）。長測每個人每分鐘都說話，碰不到這個情況；是看實測後補上的。
  - **譯音的靜音**：Gemini 安靜時仍每 0.25 秒送 250 ms 的全 0 靜音。連續超過 1 秒的靜音不播放（`OUTPUT_SILENCE_KEEP_MS`，統計 `silence_skipped`），句子中間的短停頓照播；換線時「舊連線放完了」改看最後一次**有聲音**的譯音。原本舊連線的靜音一直更新「最後收到譯音的時間」，每次換線都等滿 8 秒才關，新連線的譯音排在後面（照順序播、即時速度），延遲每換一次線就多幾秒、而且不會消失 —— 很可能就是第一次長測聽者端延遲越來越大的原因（p50 到 7.3 秒）。延遲統計也改成只看有聲音的譯音（以前把靜音也當成譯音，數字不準）。
- **使用者親自驗收（2026-11-11，三個 Chrome 視窗、真人麥克風；講者選繁體中文，聽者英文、韓文）發現的三件事**（這一輪的判斷與修正後來大多被下一節「第二次親自驗收後的修正」取代：第 1 件的真正原因是 LiveKit 不把「誰在說話」告訴沒訂閱的人，第 2 件改用講者自己選的語言，第 3 件是送音比譯音早停）：
  1. **金鑰改錯後，聽者沒有改播原聲、也沒有「無法翻譯」**：Agent 那邊照設計在 0.2 秒內 log「API key not valid」並撤下 tx（試了 3 次都一樣），所以問題在網頁。用「一句短話＋6 秒安靜」重播的假麥克風、兩種音量（含 -16 dB）重現，聽者都在約 6.5 秒後改播原聲，**沒重現**。原本的規則要等 LiveKit 判斷講者「正在說話」才開始算 5 秒；改成 Agent 撤下我正在聽的 tx、講者麥克風開著時，從撤下那一刻就開始算（`planListening` 的 `previousTranslationTracks`／`micOn`），不再依賴 LiveKit 的說話判斷。
  2. **同一位講者，兩位聽者看到不同的「翻譯自Z」，還出現越南文**：Agent log 顯示同一句話，翻成英文的那條偵測成 `vi`、翻成韓文的那條偵測成 `en`；每位聽者看的是自己那條翻譯的偵測結果。改成每位講者一個共用的偵測（`translator/src/source_language.py` 的 `SpeakerLanguage`，router 每位講者一個）：最近 8 秒（`SOURCE_LANG_WINDOW_SEC`）偵測最多次的語言（平手時維持目前的、再來是講者自己選的語言）；會議裡每個人都選了語言時，只採用這些語言（會議是繁中／英／韓時 `vi` 不算），近 8 秒只有其他語言時當成不知道（「翻譯中」）。換語言時，要等新語言的偵測次數超過舊的才會換（約 1–2 句）。
  3. **「Can you hear me?」翻成「你聽…（停幾秒）…得到我嗎」**：直接連 Gemini 實測（macOS `say` 英文 → 繁中，照 Agent 的送法與一直送靜音各兩次），譯文都是一次出來的「你聽得到我嗎？」（說完約 2 秒後、中間沒有停頓），**沒重現**；Agent log 那段時間也沒有斷線或重連。可能是說到一半停頓（Gemini 聽到停頓就先翻）或這台電腦到 Gemini 的網路一時卡住。加了診斷：譯文在一句還沒結束時停 1.5 秒以上再出現，Agent log 會記一行「translation paused …s in the middle of a sentence」（統計 `mid_sentence_pauses`），下次發生時看得出是不是 Gemini 送晚了。
  - 同一場會議中，跑 Agent 的電腦斷網（驗收第 3 步）後 LiveKit 又派了新的 Agent 進房，重複 Agent 檢查讓新來的離開（log「another translator agent … leaving」），只有一個 Agent 在翻譯。
- **前端**：
  - 重連：自訂 `reconnectPolicy`（`src/lib/reconnect.ts`）：0、0.3、1.2、2.7、4.8 秒，之後每 5 秒，斷線滿 3 分鐘才放棄（LiveKit 預設 10 次約 1 分鐘）。
  - 「Wi-Fi 連著但沒網路」：`useWebRtcDown`（`src/components/room/useNetworkHealth.ts`）看每條遠端音軌 receiver／本地音軌 sender 的 `transport.iceTransport.state`，任何一條 disconnected／failed 持續 2 秒就顯示「連線中斷，正在重新連線…」。livekit-client 只在 PeerConnection failed（或信令 ping 逾時約 15 秒）才重連，ICE 的 disconnected 它不處理。真的「有 Wi-Fi 沒網路」沒有實測（e2e 用改寫 state＋statechange 事件模擬）。
  - 分頁被凍結／隱藏：livekit-client 收到 `window` 的 `freeze`（或 `pagehide`）事件會自己 `disconnect()`，reason＝CLIENT_INITIATED（和自己掛斷一樣）。現在 MeetingClient 用 `leavingRef` 分辨是不是自己掛斷：不是就留在會議室、顯示「連線中斷，正在重新連線…」，分頁看得見、有網路時自動重新加入（新的 token／identity，麥克風鏡頭照離開前），失敗每 5 秒再試、3 分鐘還不行才到離開頁。實測 CDP `Page.setWebLifecycleState frozen` 25 秒不會觸發 livekit 的 freeze 處理，連線也沒斷（回來照常）；e2e 用 `window.dispatchEvent(new Event("freeze"))` 測自動重新加入。headless Chrome 的 `bringToFront` 不會改變 visibilityState，背景測試改寫 `document.visibilityState` 並發出 visibilitychange。
  - 麥克風／鏡頭被拔掉：livekit-client 會在音軌 ended 時 `restartTrack({deviceId:"default"})`（成功發出 `Restarted`）；失敗就 `mute()`（發出 `Muted`）。`useDeviceRecovery` 依此提示「麥克風已中斷連線，改用「X」」或「找不到麥克風，接上後會自動開啟」（一直顯示），`MediaDevicesChanged` 時有裝置就 `setMicrophoneEnabled(true)` 並提示「麥克風已重新開啟（X）」；自己手動打開（Unmuted）就拿掉提示。裝置名稱去掉「Default - 」。
  - 叫回 Agent：`useTranslatorRecovery`＋`src/lib/translatorRecovery.ts`：Agent 曾在、現在不見 10 秒（從沒看過 Agent 時 20 秒）＋每人隨機 0–3 秒後呼叫 `POST /api/translator`，Agent 還沒回來時 30 秒後再請求；重新連線中不請求。e2e 實測：Agent 被移出後約 12–13 秒派送成功、約 15 秒新 Agent 進房（`POST /api/translator 202`）。
  - `POST /api/translator`（`src/app/api/translator/route.ts`）：JSON `{ room }`＋`Authorization: Bearer <自己的 LiveKit token>`；`TokenVerifier` 驗簽章、`video.room`＝這場、`roomJoin`、本人在房間（listParticipants）；Agent 已在 → 200 `{status:"present"}`；30 秒內派過 → 202 `pending`；否則 `AgentDispatchClient.createDispatch` → 202 `dispatched`。錯誤：401（沒有／無效 token）、403（別場或不在房間）、404（沒有這場）、400、413、405（GET）。LiveKit 的 `AgentDispatchState.createdAt` 單位是**奈秒**（實測）；`createRoom` 也會建立一個 agentName 空白的派送，所以只看 `gemini-translator` 的。
  - token API：請求內容最多 2 KB（串流讀取，超過就停，413）；發 token 前 `listParticipants` 數人數（不算 kind＝4 的 Agent），8 人就回 409，前端顯示「這場會議已滿（最多 8 人）」；房間不存在或查不到時照常發。e2e：8 人在會議時第 9 人被擋，有人離開後就能進。
  - 共用的伺服器程式放 `src/app/api/_lib/livekit.ts`（`_` 開頭的資料夾不會變成網址）。
  - 房間有兩個翻譯 Agent 時路由只看 identity 最小的（`pickTranslatorAgent`），其他 Agent 的音軌不訂閱。
  - 鍵盤：打開側邊面板時焦點移到面板（`<aside tabIndex=-1>`），Esc 關閉並把焦點還給打開它的按鈕（下拉選單開著時 Dropdown 先處理 Esc 並停止傳遞）。
  - 滑鼠提示文字：`src/components/ui/Tooltip.tsx`（Material 3 plain tooltip：12px、圓角 4px；會議室淺色 `bg-on-dark`、淺色頁面深色 `bg-inverse`／`text-on-inverse`），滑鼠停 0.5 秒或鍵盤聚焦（:focus-visible）出現，移開、按下、Esc 消失；`aria-hidden`（按鈕已有 aria-label）。用在底部列 5 顆按鈕、面板關閉、準備就緒卡片的關閉／複製、會前預覽的麥克風／鏡頭圓鈕與 3 個裝置選單（顯示完整裝置名稱）；移除所有 `title`。
  - 提示的位置：字幕區開著時放在字幕區上方（`RoomNotices aboveCaptions`），不蓋住最新的字幕。
  - 除錯（只有 `?debug=1`）：`window.__yiqiDebug = { room }`（離開會議時刪掉），e2e 用來模擬完整重連（`room.simulateScenario("full-reconnect")`）、拔麥克風、改寫 ICE 狀態。
- **Agent 當掉實測**（`kill -9` 某場會議的 Agent 工作行程）：LiveKit 約 20 秒後把它的參與者移出，並**自動把同一個 job 重新派送**（同一個 job id → 同一個 Agent identity；log「received job request」），新的行程約 1 秒後回到房間、照常翻譯。網頁的自動叫回這時不會觸發（Agent 只消失 1–2 秒）；它負責的是 Agent 正常離開或被移出（例如被管理 API 移出、斷網太久）的情況。這 20 秒內 tx 音軌還在但沒聲音（見已知問題）。
- **LiveKit 安全實測**：一般參與者用 `stream_text(sender_identity="別人")` 送字幕時，收到的人看到的送出者仍是他本人（LiveKit 伺服器改寫；只有 Agent 能代講者送）→ 前端「送出者是 Agent 或就是講者本人」的檢查足以擋掉冒名字幕。
- **livekit-client 2.19.0 的兩個記憶體洩漏（已用 pnpm patch 修好，`patches/livekit-client@2.19.0.patch`，登記在 `pnpm-workspace.yaml` 的 `patchedDependencies`）**：
  1. `Room.cleanupRegistry`（FinalizationRegistry）登記的清除函式建在建構子的 scope 裡，那個 scope 也有 `this`，所以登記本身讓每個 Room 永遠不會被回收。改成直接登記 AbortController（registry 收到時呼叫 `abort()`）。
  2. 信令 WebSocket 的 ReadableStream 在 socket 關閉時沒有結束，讀取迴圈的 `reader.read()` 永遠等待，連帶留住 SignalClient → RTCEngine → Room。改成 socket `close` 時 `controller.close()`。
  - 2.23.0（2026-10-16 最新）改了 devicechange 的 listener，但 registry 的寫法還在，升級也要再確認。修之前每進出一次留下 1 個 AudioContext、1 個 WebSocket、4 個事件監聽；修之後 heap snapshot 只剩 React 上一次 render 的那一個 Room（不累積），事件監聽數 10 次都一樣。
- **資源清理實測**（`tests/e2e/cleanup.spec.ts`，同一分頁進出 10 次，每次換語言、開關面板，強制 GC 三次再量）：RTCPeerConnection、使用中的鏡頭／麥克風、`<audio>`／`<video>` 每次都歸 0；DOM 節點 187 不變；事件監聽 636 不變；JS heap 11.4 → 13.2 MB（heap snapshot 比對：增加的是瀏覽器編譯的程式碼與樣式快取，不是留著的物件）。
- **e2e 的模擬方式**：整台電腦斷網＝三個瀏覽器 `context.setOffline(true)`＋對 Agent 所有行程送 SIGSTOP 15 秒再 SIGCONT（`pauseAgentProcesses`，用 ps 找 `src/agent.py dev` 和子行程）；拔麥克風＝改寫 `navigator.mediaDevices.getUserMedia`／`enumerateDevices` 並對音軌發出 `ended`、接回＝還原後發出 `devicechange`；金鑰錯誤（`pnpm test:bad-key`）＝備份 `translator/.env.local`、在金鑰後面加一個字、測完從備份還原並比對 sha256。

### 第二次親自驗收後的修正（階段 5，2026-11-11）
使用者重測（三個 Chrome 視窗、真人麥克風）仍遇到：金鑰改錯後沒有原聲也沒有「無法翻譯」、講中文只顯示「翻譯中」、譯音講到一半停好幾秒才繼續。讀了兩次測試的 Agent 紀錄、核對官方原始碼與文件、直接對 Gemini 做實驗後，原因和上一輪的判斷不一樣：

- **LiveKit 只把「誰在說話」告訴有訂閱那個人的人**：官方伺服器（livekit/livekit）`pkg/rtc/participant_signal.go` 的 `SendSpeakerUpdate` 只送 `p.IsSubscribedTo(participantID) || participantID == p.ID()` 的講者；`subscriptionmanager.go` 的 `IsSubscribedTo`＝訂閱了那個人任何一條音軌或影像就算。聽譯音的人不訂閱講者原聲（`autoSubscribe: false`），講者又關著鏡頭時完全沒有訂閱 → `participant.isSpeaking` 永遠是 false。之前所有端對端測試的假鏡頭都開著（有訂閱鏡頭畫面），所以測不出來；階段 3 記的「不訂閱講者原聲也有說話亮框」只在講者開著鏡頭時成立。
  - 重現：`tests/e2e/camera-off.spec.ts`（A 關鏡頭說中文、B 聽日文；暫停 Agent 行程後 B 改選韓文，譯音一直不出現）修改前失敗（B 一直停在「等待譯音」、A 的格子沒有亮框），修改後通過。
  - 備援改看講者的麥克風（`src/lib/listening.ts` 的 `planListening`，`RemoteSpeaker` 是 `{ identity, lang, micOn }`）。麥克風開關是參與者資料的一部分，沒訂閱也會收到（livekit-client 2.19.0 的 `RemoteTrackPublication.updateInfo` 發出 Muted／Unmuted）；`useTranslationRouting` 的 `ROUTING_EVENTS` 改聽 `TrackMuted`／`TrackUnmuted`，不再聽 `ActiveSpeakersChanged`。
  - 說話亮框：`src/components/room/useTranslatedVoiceActivity.ts` 每 100 毫秒用一個共用的 AudioContext 量「我正在聽的那條 tx 音軌」的音量（峰值 ≥ 0.02 算有聲音，停 0.5 秒才熄滅，`src/lib/voiceActivity.ts`），`ParticipantTile` 的亮框＝LiveKit 說他在說話（且沒靜音）或譯音有聲音。沒有正在聽的譯音時不開 AudioContext 和計時器。
- **Gemini 的語言偵測在真人聲音上不可靠**（兩次親自測試的 Agent 紀錄）：使用者說中文時，翻成英文的那條偵測成 `vi`、翻成韓文的那條先後是 `en`、`vi`、`zh`；重測時同一時間一條說 `vi`、一條說 `en`，之後一條一直說 `zh`、另一條一直說 `en`（各條翻譯各自判斷，而且會維持很久）。用 macOS `say` 的聲音則每次都對（`zh`、`en`）。所以「翻譯自Z」與字幕的原文語言改用講者自己選的語言，偵測只給選原文的講者用（`translator/src/source_language.py` 的 `SpeakerLanguage.set_own_language`；網頁用同一條規則 `translationSourceLang()`）。
- **譯音講到一半停住的原因：送給 Gemini 的聲音比譯音早停**（暫存腳本直接連 Gemini，macOS `say` 的英文長句 8.1 秒／中文長句 12.5 秒／短句約 1 秒，共約 60 條連線）：
  | 送法 | 結果 |
  |---|---|
  | 說完後一直送靜音（範例原本的做法） | 譯音在說完後約 3–3.5 秒講完，沒有停頓；短句在說完後約 2 秒一次講完 |
  | 說完 0–0.5 秒就送 `audioStreamEnd` | 最後幾個字被扣住不講（「發布會。」「grown by 20%」沒出來）；5 秒後送下一句的聲音，扣住的部分才在 1–2 秒內冒出來 → 聽起來就是「講到一半停 4–5 秒才繼續」 |
  | 說完 1 秒以上才送 `audioStreamEnd` | 這一句會講完 |
  | 說完 2 秒後停送（階段 5 原本的做法；有沒有送 `audioStreamEnd` 都一樣） | 這一句會講完，但下一句常被拆開：英文短句 6 次都先出「可以」、1 秒後才出「聽到我嗎？」（一直送時是一次出來的「你聽得到我嗎？」）；中文短句 4 次有 2 次先冒出 0.25 秒聲音、停 2.3–2.8 秒才講整句 |
  | 等有聲譯音停 1.5 秒才送 `audioStreamEnd`、停送（新做法，在說完後 3.9–5 秒送出） | 13 次都和一直送一樣：一次講完、沒有 0.75 秒以上的停頓；停 2、7、12、25 秒後的下一句也正常 |
  - 結論：Gemini 的輸出跟著輸入走。輸入比輸出早停，結尾就被扣到下一次有聲音才出來，下一句也容易錯位。真人說話時 Gemini 的延遲比合成語音不穩，原本「說完 2 秒就停」剛好卡在譯音講到一半（使用者聽到的「你聽…（幾秒）…得到我嗎」那次，譯音第一段和結束訊號幾乎同時）。官方文件只說暫停超過 1 秒要送 `audioStreamEnd`「flush any cached audio」，沒有提到這個現象。
  - 修正（`translator/src/session.py` 的 `_pump_input`／`_reply_finished`，`config.py`）：講者安靜滿 2 秒（`GATE_TAIL_MS`）後，還要等這條連線的有聲譯音停 1.5 秒（`GATE_REPLY_IDLE_SEC`）才關閉送音並送 `audioStreamEnd`；說完 4 秒都沒有任何譯音（`GATE_REPLY_WAIT_SEC`，雜音或沒東西要翻）也關；最長 20 秒（`GATE_MAX_TAIL_SEC`）。等的期間照常送麥克風的聲音。斷線期間說完的話，接回後補送時同樣等譯音講完才結束。
  - goAway 換線（`_switch`／`_close_for_reconnect` → `_drain`）：舊連線以前在停頓 0.6 秒時就收到 `audioStreamEnd`（照上表會扣住最後幾個字，而舊連線馬上要關，等於丟掉）；改成換線後持續送靜音給舊連線，直到它的譯音講完（`_drained`）才關，不再送 `audioStreamEnd`。
- **字幕和譯音分開送**：`_handle_event` 以前每送一則字幕（3 次 FFI 往返）才處理下一段譯音；改成字幕放進佇列由 `_pump_captions` 依序送出，關閉時 `_flush_captions` 送完。沒有證據顯示字幕曾經卡住聲音，但資料通道慢時會。
- **看得出卡在哪的紀錄**（都有計數，在每 60 秒的狀態列與結束時的總結裡）：
  - `translation paused X s in the middle of a sentence (when it went on: audioStreamEnd …, last speech sent …)`：用 Gemini 訊息的到達時間算，中間有空白轉錄也算（上一輪的寫法遇到空白轉錄就不算，所以什麼都沒記到）；`mid_sentence_pauses`。
  - `translated audio is going out X s after Gemini sent it`：訊息到達 → 送進會議落後 1.5 秒以上；`max_output_lag`。
  - `sending audio to Gemini took X s`／`sending a caption took X s`：單次送出超過 0.5 秒；`slow_audio_sends`／`slow_caption_sends`。
  - `the agent stood still for X s`：Agent 自己停住（沒有 CPU 時間或事件迴圈被擋住）1 秒以上；狀態列的 `stalls`。端對端測試暫停 Agent 行程時會出現這一行和一次「translation paused」，是測試造成的。
  - `stream_ends`：送出 `audioStreamEnd` 的次數。
- **Agent 紀錄看得懂了**：翻譯的名字改成「講者 identity 前 8 碼>語言」（例如 `e58d3ae0>ja`；以前是整個音軌名稱，被主控台截斷，看不出語言）；router 記下誰加入／離開、誰選了什麼語言（`participant 46c64479 chose lang=ja`）、誰開關麥克風（`mic of … muted`）。只記 identity 前 8 碼，不記名字與說話內容。
- **翻譯正在關閉時又被需要**（寫測試時發現，範例就有的問題）：講者靜音滿 10 秒、`session.aclose()` 還沒跑完時又開麥克風，`_reconcile` 會把正在關閉的工作取消在半路（舊的 tx 音軌沒撤下、Gemini 連線沒關），同時開一條同名的新翻譯。現在關閉中的 key 記在 `_closing`：`_reconcile` 不取消、也不重開，`_grace_teardown` 關完後再排一次 `_reconcile`。
- 這次連真的 Gemini 的花費：實驗約 70 條連線、共送出約 22 分鐘的聲音（估計約 0.8 美元），加上端對端測試數次（`pnpm test:web` 一次、`camera-off.spec.ts` 三次、`pnpm test:bad-key` 一次），合計估計約 NT$35–40。30 分鐘長測沒有重跑。

### 修正後的長測與補強（階段 5，2026-11-11，使用者要求「跑長測」）
- **12 分鐘長測**（`LONG_TEST_MINUTES=12 pnpm test:long`，付費層，3 人 3 種語言、同時 6 組翻譯，commit 6f5e55e 的程式）：四項都通過 —— 說話時最久 1.0 秒沒有譯音、0 次改播原聲、goAway 6 次全部在停頓時換線（先開新連線，新連線 0 次被拒、0 次意外斷線）、Agent 記憶體 +6.4 MB。聽者端延遲 p50 2.0–2.8 秒／p95 3.3–3.5 秒；送給 Gemini 的聲音 35–39%（改成等譯音講完才停之前是 30–36%）；輸入、輸出各 39,775 token，約 0.97 美元（約 NT$31；換算成 30 分鐘約 2.4 美元，比之前的 2.2 美元多約一成）。
- 這次看到的事與補強：
  1. **Gemini 自己會在一句話中間停約 2 秒**，講者一直在說話時也會（12 分鐘 4 次）。日文翻英文每一輪都停在同一句（補強後的 3 分鐘長測 3 次，1.7–2.0 秒；聽者那 1.8 秒沒有聲音）：日文的動詞在句尾，Gemini 要等講者講到那裡才翻得出後半句，是同步口譯本來的現象（直接連 Gemini、一直送聲音時也一樣）。
  2. 這種停頓如果剛好落在講者說完之後，「有聲譯音停 1.5 秒就停止送音」會把後半句扣住。所以改成：最後一段譯文還沒有句尾（句號、問號、驚嘆號）時，要等有聲譯音停 4 秒（`GATE_REPLY_OPEN_IDLE_SEC`）才停止送音；換線時舊連線同理（`DRAIN_OPEN_IDLE_SEC`）。有句尾時照舊 1.5 秒。
  3. 6 次換線有 1 次舊連線關掉時最後一段譯文沒有句尾（小美→en；原因見下一條，不是被切斷）。
- **補強後的 3 分鐘長測**（約 NT$8）：四項都通過（最久 1.8 秒、0 次改播原聲、Agent 記憶體 −2.5 MB；3 分鐘內沒有遇到 goAway）。
- **譯文沒有句尾標點（open ending）**：中文翻英文的譯文整輪用逗號連成一句，最後常常沒有句號（3 分鐘長測的小美→en 每一輪都是；直接連 Gemini 念同一段話時有句號，所以和經過 Chrome 的聲音有關）。這時 Agent 等有聲譯音停 4 秒才停止送音，比有句號時多送約 2.5 秒（小美→en 送出 40%，小美→ja 36%）。下一輪開口後，聽者照平常的延遲（2.3–3.8 秒）才聽到譯音、沒有東西提早冒出來，所以不是句尾被扣住。
- **卡頓的紀錄怎麼看**（`translator/src/session.py` 的 `_note_text_gap`、`_note_stream_end`）：
  - `translation paused X s in the middle of a sentence (…)`：上一段譯文沒有句尾、下一段隔了 1.5 秒以上才到（計數 `mid_sentence_pauses`；長測事件 `mid_sentence_pause` 的 `kind`）。括號裡是哪一種：
    - `held_back`（WARNING，計數 `held_back_endings`）：停止送音時 Gemini 還沒把句子講完，就是使用者聽到的那種卡頓，修正後不應該出現。有證據才算：停止送音之後還收到沒講完的譯文（`while Gemini was still translating`）、講者說完 20 秒 Gemini 還在翻而強制停止、或沒有新的說話聲音剩下的部分卻出來了（`no new speech had been sent`）。
    - `stall`（WARNING）：送音沒停，譯文卻停了；括號寫講者當時還在說話（`the speaker kept talking`）或已經說完多久。通常是 Gemini 自己的停頓（上面第 1 點），或 Agent 自己停住（另有一行 `the agent stood still`）。
    - `speaker_pause`（INFO）：講者自己在句子中間停頓。
  - `the translation went quiet without ending its sentence (X s ago); the input stops`（INFO，計數 `open_endings`）：譯文沒有句尾就安靜了，Agent 停止送音；不算卡頓。使用者回報「句子被切斷」時，用時間對這一行。
  - `Gemini was still translating 20s after the speech; the input stops anyway …`（WARNING，長測事件 `forced_stream_end`）：強制停止送音。
  - 換線：舊連線還沒安靜就被關掉（等到上限或被伺服器關）而且句子沒講完，才算「停在句子中間」（`switches_mid_sentence`）；安靜了才關、只是沒有句尾的算 open ending。
  - 補強當下的寫法把「上一輪譯文沒有句尾＋下一輪的第一段譯文」也算成 `held_back`（3 分鐘長測 3 次，每次「停了 43 秒」）：是誤判，已改成上面的規則。
- **瀏覽器記憶體沒有越用越多**：12 分鐘長測每分鐘抽樣的 JS heap 從約 21 MB 變成 39–44 MB（之前的 30 分鐘長測一直在 20 MB 左右），但抽樣的數字包含還沒回收的垃圾。強制回收（GC）後再量：3 分鐘長測 12.5→13.5、12→13、11.8→12.9 MB；另外用「假的翻譯 Agent」（不連 Gemini、不花錢）開 4 人會議量 10 分鐘，每分鐘強制回收後量一次：聽譯音的兩人 13.4→12.2、12.2→12.0 MB，聽原聲的 12.3→11.6 MB，講者 12.7→13.2 MB（中間都在 ±0.7 MB 內上下），DOM 節點數不變。抽樣數字變高是「譯音亮框」每 0.1 秒量一次音量、亮框變化時重畫留下的垃圾，瀏覽器之後自己回收。長測報告現在兩種數字都列。
  - 順便修的小地方：瀏覽器不讓分頁分析聲音（AudioContext 停在 suspended）時，`useTranslatedVoiceActivity` 原本每 0.1 秒呼叫一次 `resume()`、每次留下一個等待中的 promise；改成同一個 AudioContext 只等一次。修改後用假的翻譯 Agent 確認：講者關鏡頭時，聽譯音的人照樣看到亮框跟著譯音亮滅。
  - 假的翻譯 Agent（暫存腳本，沒進專案）：用 `kind: "agent"` 的 LiveKit token（Python `api.AccessToken().with_kind("agent")`，加上 attribute `yiqi.translator=1`）加入會議，發布 `tx:<講者 identity>:<語言>` 音軌（自己產生的聲音），用 `stream_text(topic="lk.translation", sender_identity=講者)` 送字幕；只啟動網站（`pnpm run dev:web`，不啟動真的 Agent，房間就只有這個假的）。網頁會把它當成翻譯 Agent，可以免費測聽音規則、亮框、字幕與記憶體。
- 花費：12 分鐘長測約 NT$31、3 分鐘長測約 NT$8、直接連 Gemini 的小實驗（4 條連線）約 NT$5、最後重跑的兩個端對端測試約 NT$3，合計約 NT$47（加上這一輪修正之前的 NT$35–40，這個對話共約 NT$85）。
- **使用者親自重測（2026-11-11 23:18–23:22，三個 Chrome 視窗、真人麥克風；講者選繁體中文，聽者英文、韓文）：回報都正常。** Agent 紀錄對得上：兩組翻譯的延遲約 2.2–2.3 秒、沒有任何「translation paused」；翻譯進行中把金鑰改錯，0.2 秒內撤下兩條譯音，改回後不到 1 秒重新發布；講者靜音超過 10 秒後改錯金鑰、再開麥克風，兩組翻譯都開不起來（照備援改播原聲），改回後不到 1 秒恢復。測完金鑰是對的（最後一次改動後譯音有發布）。這次只測了約 4 分鐘。

### 部署上線（階段 6，2026-11-12）
- **官方文件（2026-11-12 讀）**：
  - LiveKit（`lk docs get-page /deploy/agents/...`）：`lk agent create` 註冊 Agent、寫 `livekit.toml`、上傳程式、在 LiveKit Cloud 用我們的 Dockerfile 建置，再部署到 production；之後 `lk agent deploy` 是滾動更新（新版通過健康檢查才接新會議，舊版最多留 1 小時把進行中的會議做完）。`--region` 在非互動模式必填；**可部署的地區只有 `us-east`（美國維吉尼亞）、`eu-central`（德國法蘭克福）、`ap-south`（印度孟買）**，建立後不能改。`--secrets-file` 的值全部加密上傳，**除了 LiveKit 的 3 個變數**（LiveKit Cloud 自動提供、不能設）；`lk agent secrets` 只看得到名稱；`update-secrets` 會滾動重啟。上傳的建置內容排除 `.env`、`.env.*` 和 `.dockerignore`／`.gitignore` 列的檔案（lk 2.19.4 用的 server-sdk-go v2.19.0 `pkg/cloudagents/upload.go` 的 `defaultExcludePatterns` 也寫死 `**/.env`、`**/.env.*`）。建置上限 10 分鐘、上傳 1 GB。
  - LiveKit 免費 Build 方案：所有會議結束後 Agent 可能被關掉，下一場會議要 **10–20 秒冷啟動**才進房（付費方案的 production 一直開著）；同時最多 5 個 Agent session；每月 Agent 1,000 分鐘（Agent 連在會議裡的時間）、WebRTC 參與者 5,000 分鐘、下載 50 GB；**用完就停**（新的請求失敗、不收費），每月 1 號重算，同一個使用者的所有免費專案共用；不能用非 production 的 deployment（Ship 起）和 instant rollback（付費）。價格頁（livekit.com/pricing）：Ship 每月 50 美元起（Agent 5,000 分鐘、超過每分鐘 0.01 美元、同時 20 個），Scale 500 美元起。
  - Vercel（`vercel.com/docs/....md`）：CLI 上傳**不看 `.gitignore`**，預設只排除 `.git`、`node_modules`、`.next`、`.vercel`、`.env.local`、`.env.*.local`、`.venv` 等，其他要寫 `.vercelignore`；`vercel login` 是 OAuth device flow；pnpm 版本看 lockfile（v9 → pnpm 9 或 10）；新專案預設 Node.js 26.x；Hobby 只限個人非商業用途，每月 100 GB 流量、100 萬次函式呼叫、4 小時 Active CPU、每天 100 次部署，超過要等 30 天；預設部署保護（Standard Protection）：正式網域公開，每次部署的專屬網址要登入 Vercel。
- **LiveKit CLI**：Homebrew 的 lk 2.19.3 → `brew upgrade livekit-cli` 升到 2.19.4（官方部署文件要求最新版；不需要 sudo）。`~/.livekit/cli-config.yaml` 原本就有專案 `shixunhuiyifanyixitong`（預設，和兩個 .env.local 同一個 LiveKit 專案）與 `meet-translate`（另一個專案，沒有 Agent），所以不用 `lk cloud auth` 重新登入。
- **翻譯 Agent**：`cd translator && lk agent create --project shixunhuiyifanyixitong --region ap-south --secrets-file .env.local --yes .` → Agent ID `CA_2M4y27Dpuzs2`，寫出 `translator/livekit.toml`（專案 subdomain＋Agent ID，不是金鑰，進 git，之後 `lk agent deploy` 用）。用既有的 Dockerfile（偵測為 python.uv、Python 3.13）和 `.dockerignore`；secrets 只有 `GEMINI_API_KEY`（`GEMINI_MODEL` 沒設 → 預設模型）。建置約 2 分鐘。建置紀錄有一行提醒：範例 Dockerfile 的 `uv run src/agent.py download-files` 已不建議使用（改用 `python -m livekit.agents download-files`）；我們沒有要下載的模型檔，不影響，Dockerfile 沒改。每個版本自動記 git commit／branch（工作區有沒 commit 的變更時另記 tree hash）。
  - 雲端 worker 註冊在 **India South**（agent_name `gemini-translator`）；容器裡沒有 `.env.local`，Gemini 金鑰從環境變數讀（`config.py` 的規則）。每 60 秒的 agent status 照常（rss 約 220 MB、parent 約 107 MB）。
  - `lk agent status`：Running、ap-south、CPU 上限 2、記憶體 4 GB；replicas 剛部署完 0/1/1，有會議時 1/1/1。
- **網站**：
  - Vercel CLI 用 `npx --yes vercel@65.14.0`（2026-11-09 版，固定版本）。`vercel login`：CLI 印出 `https://vercel.com/oauth/device?user_code=XXXX-XXXX`，使用者在瀏覽器登入 Vercel、確認代碼和這台電腦的地點後按 Allow。帳號 scope `julian-f2c3`（Hobby）。帳號裡原本有一個 5 天前的專案 `meet-translate`（https://meet-translate-neon.vercel.app，應該是之前部署的官方範例），沒有動它。
  - `vercel link --yes --project yiqi-kaihui --scope julian-f2c3`：建立專案、偵測到 Next.js，寫 `.vercel/project.json`（`.gitignore` 已排除）。**它還會在根目錄 `.env.local` 加上一行註解和 `VERCEL_OIDC_TOKEN`**（Vercel OIDC 的短期權杖，網站用不到）→ 已刪掉，檔案還原成原本的 3 個變數（大小和原本一樣）。
  - 環境變數：用暫存腳本從根目錄 `.env.local` 讀值，經 stdin 傳給 `vercel env add <名稱> --environment production,preview --sensitive --yes --force`（值不出現在指令、畫面、log）；`vercel env ls`：3 個都是 Secret（Hidden）、Production＋Preview。
  - `.vercelignore`（新增）：排除 `/translator`（含 `translator/.env.local`）、`.env*`（留 `.env.example`）、`/test-results`、`/playwright-report`、`*.tsbuildinfo`、`/.claude`、`/docs`、`/CLAUDE.md`。`vercel deploy --dry --json`：115 個檔案、1.6 MB，ignored 有 `.env.local`、`translator` 等；部署後用 Vercel API（`vercel api /v6/deployments/<id>/files`）看實際上傳的檔案：只有 `.env.example`，沒有 `translator/`。
  - `vercel deploy --prod --yes`：Vercel 自己用了 pnpm 10.18.0（「Detected `pnpm-lock.yaml` version 9 generated by pnpm@10.x from package.json#packageManager」，修正檔照常套用）、Node 26.x、Next.js 16.3.8；`next.config.ts` 的 `output: "standalone"` 沒有影響；建置約 1 分鐘。不用 `vercel.json`、沒改 `package.json`。
  - 網址：正式網域 **https://yiqi-kaihui.vercel.app** 公開（200）；每次部署的專屬網址（`yiqi-kaihui-<亂碼>-julian-f2c3.vercel.app`）被部署保護擋住（302 到 Vercel 登入）→ **分享時只用正式網址**。API：`GET /api/token` 405、內容錯誤 400、`POST /api/translator` 沒帶 token 401。
- **正式網址的自動檢查**（暫存腳本 `prod-smoke.mjs`：用專案的 `@playwright/test` 驅動本機 Chrome＋假裝置，沒有進專案；檢查時本機沒有開 Agent）：A（繁體中文，假麥克風播放 macOS `say -v Meijia` 的中文）發起會議，B（日文，不開麥克風，`?debug=1`）加入：
  - token API 200；A 進會議後 3.7 秒 Agent 已在房間（剛部署完 worker 還開著，不是冷啟動）。
  - B 只訂閱 `tx:A:ja`；A 開口後約 8 秒（B 加入後約 4 秒）聽到 AI 譯音、同時出現日文字幕（「まず、このシーズンの売上データを見てください。」等），名字列「說中文的小美（原文語言：中文）」、標籤「翻譯自中文」；雲端 Agent 紀錄 latency_p50 3.43 秒；網頁 console 沒有錯誤。
  - 用 LiveKit API 把 Agent 移出：B 立刻改聽原聲＋「無法翻譯」；約 14 秒後兩個網頁都呼叫 Vercel 上的 `/api/translator`（202），Agent 回到房間，約 16 秒切回譯音、17 秒聽到聲音。
  - **兩個網頁在 0.1 秒內同時請求叫回 Agent，伺服器派了兩次**（「30 秒內派過」的檢查在兩個同時的請求之間來不及生效），雲端收到兩個工作；後到的那個照重複 Agent 檢查自己離開（log「another translator agent … leaving」），聽者沒有受影響。網頁每人隨機延遲 0–3 秒才請求，這次剛好很接近。
  - Gemini 費用約 NT$2。
- **本機 Agent 和雲端 Agent 同時在線時的派送**（暫存腳本 `dispatch-test.mjs`，不花 Gemini）：開 `pnpm run dev:agent`（本機 worker 註冊在 Japan），用 LiveKit API 建 8 個空房間、各派送一次 `gemini-translator` → **8 次全部派給本機**，雲端（India South）0 次。看起來 LiveKit 先派給和房間同地區的 worker：台灣的會議（房間在 Japan）在本機 Agent 開著時都會交給本機。
- **使用者用手機親自驗收（2026-11-18 回報）**：照測試步驟（電腦用 Chrome 發起會議、選繁體中文、說中文；手機關掉 Wi-Fi 改用行動網路，用手機瀏覽器開會議連結、關麥克風、選日文）測正式網址，回報「手機瀏覽器也能加入、選語言並聽到翻譯 正常」；手機切到背景沒有測。回報時雲端 Agent 已閒置睡著（`lk agent status`：Sleeping、replicas 0/1/1），`lk agent logs` 看不到那場會議的紀錄；LiveKit 的 Analytics API（每位參與者的連線資訊）要 Scale 方案，免費方案不能用，所以手機那次的網路與冷啟動時間沒有另外量到。

### 介面改版「墨紙」（2026-11-14）
使用者要求：介面太像 Google，整個換成另一種風格，而且只能動介面。風格由 Claude 決定（使用者只說「換成另一種」），規格在「介面規格」。

- **只改外觀與版面**：介面文字（`src/lib/strings.ts`）、所有邏輯（聽音規則、字幕、連線、API、翻譯 Agent）都沒動；`src/lib` 只改了 `avatar.ts` 的頭像色盤（8 個顏色，單元測試不用改）。之前各階段筆記裡的舊樣式名稱（`bg-primary`、`bg-active`、`bg-off`、`text-on-dark`…）、Material Symbols 的 `ICON_NAMES`／`ICON_FONT_URL`、Roboto、Material 樣式的 tooltip 都已經不存在，以這一節與 `globals.css` 為準。
- **測試靠的東西都保留**：`data-testid`、`data-state`、`data-variant`、`data-speaking`、`data-participant-name`…、每個按鈕的 `aria-label`、元素角色（工具列是 `<footer>`、側邊面板是 `<aside aria-labelledby>`、準備就緒卡片與字幕區是 `<section>`）、字幕名字列 `caption-speaker` 的文字（頭像放在它外面）、提示方塊裡只有文字、鍵盤 Tab 順序（麥克風→鏡頭→語音翻譯→退出通話→會議詳細資料；面板打開後第一個是關閉鈕、再來是語言選單）。端對端測試只改了一個顏色常數（`tests/e2e/meeting.spec.ts` 的 `OFF_RED`＝關閉中的麥克風／鏡頭按鈕底色，現在是 `rgb(74, 33, 26)`）和三處說明文字。
- **改的檔案**（都在 `src/app/(main)/`、`src/components/`）：
  | 檔案 | 改了什麼 |
  |---|---|
  | `globals.css` | 新的主題（`@theme static`：字型、紙／墨／朱紅／蜂蜜黃的顏色），工具類別 `state-layer`、`focus-ring`（預設墨色，會議室用 `[--focus-ring:var(--color-honey)]`）、`stamp`（主要按鈕的朱紅位移陰影）、`paper-grid`（淺色頁面很淡的點陣）、`scrollbar-thin` |
  | `layout.tsx` | next/font 換成 Manrope、JetBrains Mono、Noto Sans TC、Noto Serif TC；拿掉 Google Fonts 圖示字型的 `<link>` |
  | `ui/Icon.tsx` | 自己畫的 SVG 線條圖示（`mic`、`camera`、`speaker`、`translate`、`leave`、`info`、`alert`、`close`、`copy`、`check`、`headphones`、`globe`、`link`、`arrow-right`、`chevron-down`）；`mic-off`、`camera-off` 是原圖示加斜線（用 SVG 遮罩在斜線兩側留空隙，遮罩名稱用 `useId`） |
  | `ui/Logo.tsx`、`src/app/icon.svg`、`favicon.ico` | 新 logo（朱紅印章＋引號「」＋聲波）；`favicon.ico` 用暫存腳本把 `icon.svg` 轉成 16／32／48 像素（本機 Chrome 截圖後包成 ICO），改 logo 時三個要一起改 |
  | `ui/Tooltip.tsx`、`ui/Avatar.tsx`、`ui/Dropdown.tsx` | 提示改成圓角小方塊；頭像改成圓角方形；選單選項高度 44px（`OPTION_HEIGHT`／`MENU_CHROME` 要和選項的 `h-11`、選單的 `p-1.5` 一致） |
  | `page.tsx`、`home/*` | 首頁只剩正中間的「發起會議」與代碼欄位、右上角的時間（一開始做的是左右兩欄＋插圖，同一天使用者看過後要求把 logo、大標題、副標、插圖與說明都拿掉）。時間那一列用絕對定位浮在上面，內容才會在整個畫面的正中間。`home/HomeIllustration.tsx` 與 `strings.ts` 的 `home.title`／`subtitle`／`featureTitle`／`featureBody` 現在沒有畫面在用，先留著（想加回來時不用重做）；`HomeClock` 還不知道時間時不顯示 |
  | `[code]/not-found.tsx`、`meeting/LeftMeeting.tsx` | 置中的紙色卡片；右上角的時間用絕對定位浮在上面，不影響卡片置中。離開頁與找不到會議頁卡片上的 logo 後來都拿掉了（使用者要求）：卡片矮了 68px、仍在正中間，標題與按鈕因此往上約 34px |
  | `meeting/PreJoin.tsx`、`MediaProblemPanel.tsx` | 名字標籤在預覽左下、開關按鈕在右下；名字欄位的標籤在欄位上方；三個裝置選單直排在右欄（元件 `DeviceSelect`）；左上角的 logo 後來拿掉了（使用者要求），原本那一列（72px 高）後來改放右上角的時間，高度沒變，其他東西的位置不變 |
  | `room/Room.tsx` | 只改了最後的版面：左邊主畫面（`RoomHeader`、視訊區、字幕區、`ControlBar`、提示、準備就緒卡片、除錯面板），右邊是打開時才有的側邊面板（現在在 `<footer>` 後面，整條到底） |
  | `room/RoomHeader.tsx`（新） | 上方細列：左邊會議代碼、右邊時間（原本在底部列左邊）。一開始還有 logo 與產品名，使用者要求拿掉；高度沒變（48px），視訊區的位置不動 |
  | `room/ControlBar.tsx` | 底部置中的浮動工具列；不再收 `code`；「退出通話」多了看得見的文字（同一個字串） |
  | `room/ParticipantTile.tsx`、`VideoGrid.tsx` | 名字標籤、蜂蜜黃亮框、標籤與靜音圖示的樣式；格子間距 10px |
  | `room/CaptionsArea.tsx` | 最新一段左邊蜂蜜黃的線、較舊的變淡、上緣淡出；高度沒變（`h-[26vh] min-h-40 max-h-72`，`RoomNotices` 的位置算式靠它） |
  | `room/SidePanel.tsx`、`TranslationPanel.tsx`、`TranslationIllustration.tsx`、`DetailsPanel.tsx`、`ReadyCard.tsx`、`RoomNotices.tsx`、`DebugPanel.tsx` | 新樣式；準備就緒卡片搬到左上；除錯面板往下移到上方細列下面。翻譯面板的插圖與 Beta 標籤後來拿掉了（使用者要求），下面的內容往上靠；`TranslationIllustration.tsx`、`strings.translation.beta`、`SidePanel` 的 `badge` 現在沒有畫面在用，先留著 |
- **Tailwind 4**：主題用 `@theme static`，每個顏色變數都會輸出（插圖用 `fill-seal`、`stroke-ink` 這類類別，樣式裡也直接用 `var(--color-honey)`）；`[mask-image:linear-gradient(...)]` 這種任意屬性可以用。
- **只開網站的預覽**：`.claude/launch.json` 多了 `web`（`pnpm run dev:web`，不開本機翻譯 Agent）。看畫面、截圖、跑不需要本機 Agent 的端對端測試都用它：不會把正式網站的會議接到這台電腦，會議裡的翻譯 Agent 由雲端的來（冷啟動 10–20 秒）。
- **驗證（都不花 Gemini 的錢）**：
  - 型別檢查、lint 0 個錯誤；前端單元測試 283 passed；`pnpm run build` 通過；`pnpm check:secrets` 沒有外洩。
  - 端對端測試 11 passed（`ui`、`meeting`、`token-api`、`cleanup`，連本機網站＋雲端 Agent，2.1 分鐘）：兩人通話全流程（含按鈕底色、斷線重連）、拒絕權限、鍵盤操作、提示文字、8 人上限、叫回 Agent 的 API、進出 10 次（DOM 節點 221、事件監聽 635，10 次都一樣）。
  - **沒有跑**：`translation`、`camera-off`、`resilience`（共 4 個測試）要連 Gemini（約 NT$5）而且要開本機 Agent（會暫停它的行程）。
  - 截圖檢查（暫存腳本，沒進專案）：本機 Chrome 假鏡頭開 3 人會議，1280×800、1920×1080、390×844；AI 譯音與字幕用「假的翻譯來源」送（下一條），看過翻譯中的標籤、蜂蜜黃亮框、3 段字幕與自動捲動、「無法翻譯」、斷線提示、準備就緒卡片、兩個面板、語言與裝置選單、離開頁、找不到會議頁。
- **假的翻譯來源在有雲端 Agent 時也能用**：identity 取 `agent-AA_fake`（比真的 `agent-AJ_…` 小）、attribute `yiqi.translator=1`，真的 Agent 看到就自己離開；說話的人全程關麥克風，真的 Agent 就算還在也不會開 Gemini 翻譯。假的來源離開後，聽者立刻變成「無法翻譯」。
- **開發模式下「請檢查會議代碼」頁可能出現的 console 錯誤**（不是程式的問題，正式網站不會有）：「Failed to execute 'measure' on 'Performance': '​MeetingPage' cannot have a negative time stamp」，畫面左下會跟著出現 Next.js 開發工具的紅色「1 Issue」。來源是 React 開發版的效能紀錄（`react-server-dom-turbopack-client.browser.development.js` 的 `flushComponentPerformance`）：伺服器元件 `MeetingPage` 用 `notFound()` 結束時，它把這段時間用 `performance.measure` 記下來，開始時間有擋負數、結束時間沒擋；開發伺服器開很久之後，伺服器和瀏覽器的計時起點會有落差，結束時間算出來是負的就丟錯。時有時無（同一頁有時沒有），頁面本身照常顯示；重開開發伺服器就不會出現，正式版（`next build`）沒有這段程式。和 `not-found.tsx` 的內容無關（`[code]/page.tsx` 從階段 1 就是這樣寫）。
- 寫截圖腳本時遇到的兩件事（都不是這次改出來的）：Next.js 的 `#__next-route-announcer__` 也是 `role="alert"`，`getByRole("alert")` 會找到兩個（要加 `filter` 或用文字找）；滑鼠已經停在按鈕上時（例如剛點完）再 `hover()` 不會跳提示文字，要先把滑鼠移開。
- **部署到正式網站（2026-11-14，使用者說「可以重新部署了」）**：先停 `web` 預覽、開 `dev` 預覽（網站＋本機 Agent），跑 `pnpm test`、`pnpm run build`、`pnpm check:secrets`，再分批跑 Playwright（`cleanup`／`meeting`／`token-api`／`ui` 11 個 2.1 分鐘；`translation`＋`camera-off` 1.7 分鐘；`resilience.spec.ts:122` 2.0 分鐘、`:217` 0.8 分鐘），15 個全部通過（分批是為了每個指令都在 10 分鐘內跑完；Playwright 會沿用已經開著的網站，不會自己再開一次）。停掉 `dev`、確認沒有殘留的 Agent 行程後，`vercel deploy --dry --json` 預檢（116 個檔案，沒有 `.env*`、`translator/`、`docs/`），再 `npx --yes vercel@65.14.0 deploy --prod --yes`。部署後用暫存腳本在 https://yiqi-kaihui.vercel.app 實際操作（本機 Chrome 假鏡頭，不開麥克風、不選語言，所以不花 Gemini）：新首頁、會前預覽、token API 200、工具列、上方細列、雲端 Agent 進房、翻譯面板、離開頁、找不到會議頁（404）、沒有向 Google 字型網站要東西、console 沒有錯誤，12 項都通過。只部署網站；翻譯 Agent 沒改、沒重新部署。測試的 Gemini 花費沒有實際量（估計約 NT$6）。最後重新開 `web` 預覽。
- **準備就緒卡片的會議連結（2026-11-14，部署後檢查截圖時發現）**：正式網址 `yiqi-kaihui.vercel.app/abc-defg-hij` 有 35 個字（localhost 只有 27 個），JetBrains Mono 13px 時要 273px，卡片裡只有 264px，差 9px 就斷成兩行（斷在會議代碼中間）；本機看不出來。修法只動 `ReadyCard.tsx` 那一列：字改 12.5px（262.5px）、`sm:truncate`（電腦寬度不換行）、「已複製」的 `<span aria-live>` 沒有字時用 `empty:-ml-2` 抵掉間距（不用 `hidden`，保留給螢幕閱讀器）→ 可用寬度 272px。量法：暫存腳本把本機畫面上的連結文字換成正式網址的長度再量行數（樣式是真的，只有那串字是替換的）；同一支腳本也能直接量正式網站。改版時要記得：**和網址長度有關的版面，要用正式網址的長度檢查**。同一天使用者同意後部署（部署前：283 個單元測試、建置、金鑰外洩檢查、11 個不用 Gemini 的端對端測試；只改一列樣式，沒有再跑要 Gemini 的 4 個），部署後在正式網址量到 1280×800 是 1 行、卡片仍是 380×202，整個網站再操作一遍 12 項都通過。

### 範例和本規格的差異
- 已處理：介面、字型、會前頁選語言、sessionStorage（階段 1、2）；語言清單換成 13 種 BCP-47 並和 translator/ 對齊、刪除 `languages.ts`、`GEMINI_MODEL` 讀環境變數、`echoTargetLanguage` 改 true、router 翻譯 lang＝none 的講者、路由 hook 照「語言規則」改寫並接到會議室（階段 3）；開 inputAudioTranscription、字幕加 `source_lang`、`final` 改成一句一段、字幕側欄換成新的字幕區（階段 4）；Gemini 換線（goAway／resumption／壓縮）、斷線暫存、額度用完或金鑰錯誤時撤下 tx、每 100 ms 送一包、金鑰改放 header、tx 在 setup 後才發布、Agent 自動叫回（階段 5）。
- 範例原本的英文 README 搬到 `docs/example-README.md`（階段 6 部署要參考）；README.md 改成給非工程師的使用說明。
- 部署（階段 6）照範例 README：Agent 用 `lk agent create --secrets-file .env.local`、範例的 Dockerfile；網站多了範例沒有的 `.vercelignore`（Vercel CLI 不看 `.gitignore`，範例的寫法會把 `translator/` 一起上傳，只靠 Vercel 預設排除 `.env.local`）。

## 進度
目前階段：全部完成（階段 0–6；階段 6 於 2026-11-18 驗收通過）

| 階段 | 內容 | 狀態 | 完成日 | 備註 |
|---|---|---|---|---|
| 0 | 環境與官方範例跑起來 | 完成 | 2026-11-10 | commit `stage 0: base on official example`（上游基準 de69b2e）；自動測試 zh→ja 譯音＋字幕通過；使用者親自驗收通過（2026-11-10） |
| 1 | Meet 風格介面（靜態畫面） | 完成 | 2026-11-10 | commit `stage 1: static UI`；7 項驗收標準自動檢查通過（72 項互動／截圖檢查、92 個前端單元測試）；1280×800、1920×1080 與 11 張參考截圖並排比對；使用者親自驗收通過（2026-11-10） |
| 2 | 接上真的視訊 | 完成 | 2026-11-10 | commit `stage 2: real video`；7 項驗收標準自動檢查通過（`pnpm test:e2e` 5 個端對端測試：兩人通話全流程含斷線重連、拒絕權限、token API、加入失敗；116 個前端單元測試）；範例頁面已刪除；使用者親自驗收通過（2026-11-10） |
| 3 | 語言選擇與 AI 翻譯語音 | 完成 | 2026-11-10 | commit `stage 3: language and AI voice`；6 項驗收標準自動檢查通過（`pnpm test:e2e` 6 個端對端測試，含三人翻譯：B 只聽日文譯音、C 聽原聲、Agent 移出 5 秒內備援＋自動切回、A 改日文、重新整理記住語言；194 個前端、34 個 Agent 單元測試）；echo 實測通過；使用者親自驗收通過（2026-11-10） |
| 4 | 翻譯字幕 | 完成 | 2026-11-10 | commit `stage 4: translated captions`；4 項驗收標準自動檢查通過（`pnpm test:e2e` 6 個端對端測試，三人翻譯測試加上字幕：B 看到「A（原文語言：中文）」＋日文字幕、逐步出現、一句一段、最多 3 段、自動捲動；C 沒有字幕區；B 改繁體中文沒有字幕、聽原聲；238 個前端、63 個 Agent 單元測試）；1280×800、1920×1080 截圖和 ref-08／ref-09 比對；使用者親自驗收通過（2026-11-10） |
| 5 | 穩定性與細節 | 完成 | 2026-11-11 | commit `stage 5: hardening`；計畫經使用者核准（Agent 自動叫回、可暫時改金鑰做自動驗證、長測 6 組翻譯），「沒聲音時不送」經使用者同意。驗收 1：e2e 整台斷網 15 秒（三人離線＋Agent 暫停）後提示重新連線、視訊／譯音／字幕自動恢復，通過；驗收 2：`pnpm test:bad-key` 通過（改聽原聲＋「無法翻譯」、改回後恢復，金鑰檔還原後和備份一樣）；驗收 3：免費層長測只有記憶體通過（額度錯誤造成中斷），使用者開通付費 Tier 1 後重跑，四項都通過（說話時最久 2.8 秒沒有譯音、0 次改播原聲、18 次換線、記憶體沒有增加，約 NT$71），補充 commit `stage 5: paid-tier long test`；驗收 4：`pnpm test:web`（267 單元＋建置＋沒有外洩＋14 e2e）、`pnpm test:agent`（158）全部通過，1280×800／1920×1080 截圖和參考圖比對過；第二次親自驗收後的修正 commit `stage 5: fixes from second hands-on check`（備援改看講者麥克風、「翻譯自Z」改用講者選的語言、等譯音講完才停止送音、譯音時的說話亮框；`pnpm test:web` 283 單元＋15 e2e、`pnpm test:agent` 185、`pnpm test:bad-key` 都通過）；修正後的 12 分鐘長測四項都通過（6 次換線都接上、最久 1.0 秒沒有譯音，約 NT$31），補強 commit `stage 5: long test after the fixes`（句子沒講完時多等到 4 秒、卡頓紀錄的分類、瀏覽器記憶體確認；`pnpm test:agent` 196、前端單元 283，端對端只重跑翻譯與關鏡頭兩個；30 分鐘長測沒有重跑）；使用者親自驗收通過（2026-11-11：照重測步驟測金鑰改錯的兩種順序、語言標示、亮框與卡頓，回報「都正常」） |
| 6 | 部署上線 | 完成 | 2026-11-18 | commit `stage 6: deploy`（部署用的 `.vercelignore`、`translator/livekit.toml` 先存在 `stage 6: deployment files from 2026-11-12`，README／CLAUDE.md 的部署紀錄隨 `ui: ink-and-paper redesign, deployed 2026-11-14` 存進 git）。2026-11-12 上線：網站 https://yiqi-kaihui.vercel.app（Vercel Hobby）、翻譯 Agent `CA_2M4y27Dpuzs2`（LiveKit Cloud，ap-south）。部署前 `pnpm test:web`（283 單元＋建置＋沒有外洩＋15 e2e）、`pnpm test:agent`（196）通過；兩個 .env.local 都沒上傳（Vercel 預演與實際檔案清單、lk 原始碼的排除規則）。驗收：1. 拿到 https 正式網址，通過；2. 不同網路的兩台裝置進同一場會議、視訊正常：以使用者的手機實測為準（測試步驟是手機關 Wi-Fi 用行動網路；免費方案沒有 Analytics API，無法另外確認網路）；3. 說中文→選日文的譯音與字幕：正式網址自動檢查通過（日文譯音＋字幕、「翻譯自中文」、Agent 移出後網站自動叫回），使用者手機也聽到翻譯；4. 手機瀏覽器加入、選語言、聽到翻譯：使用者回報正常（2026-11-18）；5. LiveKit Cloud 看得到已部署的 Agent（`lk agent list`／`status`），進度表全部完成 |
| — | 介面改版（「墨紙」風格，不屬於原本的階段） | 完成、已部署到正式網站、已 commit（`ui: ink-and-paper redesign, deployed 2026-11-14`） | 2026-11-14 | 使用者要求介面不要像 Google；看過後又逐項要求：首頁只留「發起會議」與代碼欄位、各頁的 logo 與產品名拿掉、翻譯面板的插圖與 Beta 拿掉、每頁右上角都有時間。部署前：283 個單元測試、建置、金鑰外洩檢查、15 個端對端測試（含翻譯的 4 個）全部通過；部署後在正式網址實際操作檢查 12 項都通過 |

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
- 2026-11-11（階段 5，計畫經使用者核准）：翻譯 Agent 意外離開會議時由網頁自動叫回（新增 `POST /api/translator`，只給會議中的人用）；Claude 可以暫時改動 `translator/.env.local` 的金鑰做自動驗證（備份、只加一個字、不顯示、測完還原並比對）；長測用 6 組翻譯（三人都說話、都聽翻譯）。
- 2026-11-11（階段 5）：Gemini 換線用「先開新連線（帶最新 handle）、在講者停頓時把音訊改送過去、舊連線送 audioStreamEnd 後放完再關」：實測舊連線還開著時可以 resume，所以換線期間不用暫存音訊、也不會有空檔；譯音與字幕排隊照順序播，不重疊。沒有 goAway 的意外斷線才用「暫存 5 秒音訊、接上後補送」。
- 2026-11-11（階段 5）：開 `contextWindowCompression`（slidingWindow 預設值）：文件說純音訊 session 沒開會在 15 分鐘結束；實測 Live Translate 17 分鐘都沒被切，但開了沒有壞處，照文件。
- 2026-11-11（階段 5）：tx 音軌在 Gemini setupComplete 後才發布；斷線 5 秒還沒接回、或遇到無法翻譯的錯誤（金鑰錯誤、沒權限、模型不存在、額度用完）就撤下，讓前端照既有的「5 秒沒有 tx → 改播原聲＋無法翻譯」備援，不另外加通知前端的協定。無法翻譯的錯誤每 60 秒重試（每分鐘的額度會恢復），金鑰／模型改了立刻重試。
- 2026-11-11（階段 5）：Agent 每 2 秒重讀 `translator/.env.local`（檔案存在時以檔案為準），改了金鑰或模型就讓每組翻譯重新連線：開發時改金鑰不用重開 Agent（dev 模式的熱重載只看 .py 檔，不會因為改 .env.local 重啟），驗收「改錯金鑰→改回」也能直接做。
- 2026-11-11（階段 5）：Gemini 金鑰改放 `x-goog-api-key` header（實測可用），log 一律經過 `redact()`；不再出現在網址。
- 2026-11-11（階段 5）：LiveKit 重連時間拉長到 3 分鐘；分頁被凍結時 livekit-client 自己斷線（CLIENT_INITIATED）改成留在會議室並在回到分頁時自動重新加入（以前會卡住）；另外看 WebRTC 的 ICE 狀態提早 2 秒顯示「正在重新連線」。這些都是錯誤狀態的提示（照階段 1、2 的原則，不算新功能）。
- 2026-11-11（階段 5）：麥克風／鏡頭被拔掉時，依 livekit-client 的結果顯示提示，沒有裝置時在接回後自動重新開啟（使用者原本是開著的）；鏡頭和麥克風用同一套事件一起處理。
- 2026-11-11（階段 5）：每場 8 人上限改在 token API 先查人數（LiveKit 的上限實測沒作用），滿了回 409、前端用既有的「這場會議已滿」提示。
- 2026-11-11（階段 5）：滑鼠提示文字改用自製的 Meet 風格 tooltip（Material 3 plain tooltip），移除瀏覽器原生 title（避免同時出現兩個提示）；鍵盤 Esc 關閉側邊面板並把焦點還給按鈕。
- 2026-11-11（階段 5）：livekit-client 2.19.0 的兩個記憶體洩漏用 `pnpm patch` 修（只改兩處、各幾行，`patches/livekit-client@2.19.0.patch`）；沒有升級 livekit-client（2.23.0 的寫法看起來還是會留住 Room，升級風險也比較大）。
- 2026-11-11（階段 5）：測試指令整理成兩個：`pnpm test:web`（前端單元測試＋建置＋金鑰外洩檢查＋全部端對端測試）、`pnpm test:agent`（ruff＋pytest）；長測（`pnpm test:long`）與金鑰錯誤（`pnpm test:bad-key`，會動到金鑰檔）另外跑。
- 2026-11-11（階段 5）：README 改成給非工程師的使用說明；範例原本的英文 README 搬到 `docs/example-README.md`。
- 2026-11-11（階段 5，與使用者確認）：講者有聲音時才把音訊送給 Gemini（開頭多送 0.5 秒、說完多送 2 秒後送 `audioStreamEnd`），安靜時不送，不新增按鈕或設定。原因：第一次 30 分鐘長測 6 組翻譯碰到免費額度每分鐘上限（5 次 1011 額度錯誤、每次約 1 分鐘改播原聲）；實測不送音訊時 Gemini 不算用量、連線不會斷、再說話照常翻譯。
- 2026-11-11（階段 5）：Gemini 譯音裡連續超過 1 秒的靜音不播放，換線時「舊連線翻完」改看最後一次有聲音的譯音：Live Translate 安靜時仍不停送靜音，照原本的寫法每次換線都會讓之後的譯音晚好幾秒、而且越換越晚。不是新功能（聽者聽到的內容不變，只是不再排隊）。
- 2026-11-11（階段 5）：Gemini 額度錯誤改成 15 → 30 → 60 秒重試（每分鐘的額度通常很快恢復）；其他無法翻譯的錯誤照舊 60 秒。goAway 換線開不了新連線時每 5 秒再試，來不及就在停頓時自己關掉舊連線（讓它把聽到的翻完）再立刻重連，不讓伺服器切斷。
- 2026-11-11（階段 5）：換線時舊連線至少留到「送給它的最後一句話之後 4.5 秒」、且有聲音的譯音停了 1.5 秒才關（最多 8 秒）：實測最後的譯音最晚在最後一句話之後 2.9 秒才到、前面可能先靜音 1.5 秒。
- 2026-11-11（階段 5）：一條連線 60 秒沒送音訊就送 100 ms 靜音（keepalive），避免安靜的講者的翻譯連線被 Gemini 以 inactivity 關掉；實測過「連線後先送 0.3 秒靜音」無效才改用這個。
- 2026-11-11（階段 5）：免費層的第四次長測，剩下的中斷全部是 Gemini 免費額度（多半是連線開滿約 5 分鐘時被關），程式照備援規則改播原聲並自動恢復；沒有改測試標準，交給使用者決定。
- 2026-11-11（階段 5，使用者決定）：使用者開通 Gemini 付費 Tier 1（預付），同意花約 NT$70 在付費層重跑 30 分鐘長測（有額度錯誤就提早停）。結果四項都通過、花費約 NT$71；驗收 3 用這份報告。長測後修的「換線後 watchdog 誤判」只少了不必要的重連，為了省錢沒有再重跑長測（單元測試＋e2e 驗證）。
- 2026-11-11（階段 5，使用者親自驗收後）：「翻譯自Z」與字幕的原文語言改成每位講者共用一個偵測結果（多數決），而且所有人都選了語言時只採用會議裡的語言；同一位講者在每位聽者那裡顯示一樣，也不會冒出沒人說的語言。代價：講者說的是會議裡沒人選的語言時顯示「翻譯中」。只影響標示，翻譯本身照舊由 Gemini 自動偵測。
- 2026-11-11（階段 5，使用者親自驗收後）：Agent 撤下聽者正在聽的譯音、講者麥克風開著時，備援從撤下那一刻開始算 5 秒（原本要等 LiveKit 判斷講者在說話）；屬於錯誤狀態的處理，不是新功能。
- 2026-11-11（階段 5，使用者親自驗收後）：譯文說到一半停頓的問題沒重現，只加診斷 log（`mid_sentence_pauses`），不改翻譯流程。
- 2026-11-11（階段 5，第二次親自驗收後，使用者決定）：「翻譯自Z」與字幕的原文語言改用講者自己選的語言，講者選原文時才用偵測（多數決）；取代同日稍早「多數決＋只採用會議裡的語言」的做法（那樣在偵測錯誤時只會顯示「翻譯中」）。
- 2026-11-11（階段 5，第二次親自驗收後，使用者決定）：講者關鏡頭時聽譯音的人看不到說話亮框，一起修：正在聽某人的 AI 譯音時，譯音有聲音他的格子就亮框。
- 2026-11-11（階段 5，第二次親自驗收後，計畫經使用者核准）：備援的條件從「講者在說話 5 秒」改成「講者麥克風開著 5 秒」（LiveKit 不會把「誰在說話」告訴沒訂閱那個人的聽者）；送給 Gemini 的聲音改成等譯音講完才停（每段話多送約 2–3 秒，費用略增）；換線時舊連線改送靜音到講完；字幕與譯音分開送；加上能分辨卡在哪一段的紀錄。
- 2026-11-11（階段 5）：亮框的補充用「量我聽到的那條譯音的音量」，不用「偷偷訂閱講者原聲再關掉」：後者會動到「沒訂閱＝不播」這個不漏原音的保證。
- 2026-11-11（階段 5，使用者要求「跑長測」）：修正後的長測跑 12 分鐘（一定會遇到約 9 分鐘一次的換線，約 NT$31），不重跑 30 分鐘（約 NT$71）。
- 2026-11-11（階段 5，長測後）：最後一段譯文還沒有句尾時，等有聲譯音停 4 秒（有句尾時 1.5 秒）才停止送音、才關掉換線後的舊連線：Gemini 自己會在一句話中間停約 2 秒，1.5 秒會把後半句扣住。代價：沒有句尾標點的譯文（中文翻英文常見）每段多送約 2.5 秒。
- 2026-11-11（階段 5，長測後）：卡頓的紀錄只在有證據時才記成「句尾被扣住」（停止送音後還有沒講完的譯文、強制停止、或沒有新的說話聲音卻繼續）；「譯文沒有句尾就安靜了」另外記一行、不算卡頓。原因：中文翻英文的譯文常常沒有句號，原本的寫法每一輪都誤報。
- 2026-11-11（階段 5，長測後）：瀏覽器記憶體以「強制回收後」的數字為準（長測報告兩種都列）；另外用不連 Gemini 的假翻譯 Agent 免費量了 10 分鐘，確認新的譯音亮框沒有讓記憶體越用越多。
- 2026-11-12（階段 6）：翻譯 Agent 部署在 `ap-south`（印度孟買）：LiveKit Cloud 只有美東、德國、孟買三個地區可選，孟買離台灣最近；建立後不能改地區（要換就另建一個 Agent 再刪舊的）。
- 2026-11-12（階段 6）：Vercel 專案名稱 `yiqi-kaihui`（譯起開會的拼音），正式網址 https://yiqi-kaihui.vercel.app；帳號裡原本的 `meet-translate` 專案不動。
- 2026-11-12（階段 6）：新增 `.vercelignore`：Vercel CLI 不看 `.gitignore`，所以明列整個 `translator/`、`.env*`（留 `.env.example`）、測試結果、`docs/` 等不上傳。不加 `vercel.json`、不改 `package.json`（Vercel 自動偵測 Next.js、pnpm 10.18.0、Node 26）。
- 2026-11-12（階段 6）：Vercel 的 3 個 LiveKit 變數存成 Secret、套用 Production 和 Preview（Preview 部署也能用），值從 `.env.local` 經 stdin 傳入，不顯示。
- 2026-11-12（階段 6）：`vercel link` 自動寫進根目錄 `.env.local` 的 `VERCEL_OIDC_TOKEN` 刪掉（網站用不到；`.env.local` 維持使用者自己填的 3 個變數）。
- 2026-11-12（階段 6）：`translator/livekit.toml`（LiveKit 專案 subdomain＋Agent ID，不是金鑰；`pnpm check:secrets` 也不把它當金鑰）進 git，之後 `lk agent deploy` 直接用；`.vercel/`（Vercel 專案 ID）照範例的 `.gitignore` 不進 git，換電腦要重新 `vercel link`。
- 2026-11-12（階段 6）：LiveKit CLI 從 2.19.3 升到 2.19.4（官方部署文件要求最新版，Homebrew，不需要 sudo）；Vercel CLI 照使用者的指示用 npx，固定版本 65.14.0。範例的 Dockerfile 沒改（`download-files` 的不建議使用提醒不影響）。
- 2026-11-12（階段 6）：本機與雲端 Agent 同名（本機開著時正式網站的會議會派給本機）先記在已知問題、沒改程式：要分開得讓本機用不同的 Agent 名稱，屬於規格外，要做時先問使用者。
- 2026-11-14（介面改版，使用者要求）：介面不再仿照 Google Meet，整個換成自己的「墨紙」風格（紙與墨的暖色、朱紅印章色、蜂蜜黃重點、圓角方形、襯線體標題）。使用者只說「換成另一種風格」，風格由 Claude 決定；顏色與字型集中在 `globals.css`，之後要調整只改那裡。
- 2026-11-14（介面改版）：版面也一起換（首頁左右兩欄、會前預覽的裝置選單直排、會議室改成上方細列＋底部浮動工具列＋右側整條的面板、準備就緒卡片搬到左上），因為版面本身就是「像 Google」的主要原因；功能、介面文字、流程、測試用的屬性與鍵盤順序都不變。
- 2026-11-14（介面改版）：圖示改成自己畫、寫在頁面裡的 SVG，不加圖示套件；字型全部走 next/font。網站執行時不再向 Google 的網域要任何東西。
- 2026-11-14（介面改版）：沒有新增介面文字。「退出通話」按鈕上看得見的字、會議室上方細列的產品名，都是沿用 `strings.ts` 原本就有的字串；上方細列的 logo 不是連結（避免誤點離開會議）。
- 2026-11-14（介面改版）：`.claude/launch.json` 加上只開網站的 `web`，看畫面時不開本機翻譯 Agent（本機 Agent 開著會接走正式網站的會議）。
- 2026-11-14（介面改版）：只跑不花錢的檢查（單元測試、建置、11 個不用 Gemini 的端對端測試、截圖）；要 Gemini 的 4 個端對端測試、部署到正式網站、commit 都等使用者決定。
- 2026-11-14（介面改版，使用者看過後要求）：首頁只留「發起會議」與「輸入會議代碼或連結」（含「加入」），放在畫面正中間；logo 與產品名、紅色短線、大標題、副標、插圖卡片與說明都拿掉。右上角的時間不在使用者給的截圖裡，問過使用者後決定留著。只改了 `page.tsx` 與 `HomeActions.tsx`，插圖元件與四個字串沒刪；型別檢查、lint、283 個單元測試、`ui`／`meeting` 4 個端對端測試通過。
- 2026-11-14（介面改版，使用者要求）：會前預覽左上角的 logo 與產品名也拿掉（首頁的已經拿掉）；其他東西的位置不動，所以原本那一列留著高度。`Logo`（可以點回首頁的 logo＋名稱，`src/components/ui/Logo.tsx`）和 `strings.app.home` 現在沒有畫面在用，先留著；`LogoMark`（只有圖形）還用在會議室上方細列、離開頁、找不到會議頁，使用者沒說要拿掉就不動。
- 2026-11-14（介面改版，使用者要求）：會議室上方細列的 logo 與產品名也拿掉，只留會議代碼（靠左）與時間。現在 logo 圖形（`LogoMark`）只剩離開頁與找不到會議頁的卡片在用（問過要不要一起拿掉，使用者沒有回答，先留著）。
- 2026-11-14（介面改版，使用者要求）：每一頁右上角都要有時間。會前預覽、離開頁、找不到會議頁加上和首頁一樣的時間小方塊（同一個元件 `HomeClock`、同一個位置；量過四頁的位置完全相同，其他東西沒有被擠動）；會議室本來就有（上方細列右邊），沒改。元件沒有改名或搬位置，只改了說明。
- 2026-11-14（介面改版，使用者要求）：語音翻譯面板上方的插圖與標題旁的 Beta 標籤拿掉；其餘（標題、關閉、「用你偏好的語言收聽」、語言選單、耳機提示、延遲說明）不動，只是往上靠。
- 2026-11-14（使用者的意見）：使用者問會議代碼與「你的會議已準備就緒」卡片為什麼在左上角，並表示「我又沒有叫你改」：改版時把版面一起重排（會議代碼與時間移到上方、準備就緒卡片移到左上、會議詳細資料按鈕併進工具列、側邊面板改成整條、會前預覽的名字／開關按鈕／裝置選單換位置）是 Claude 自己的判斷，不是使用者要求的。使用者目前沒有要求搬回去。**之後改介面只動使用者指到的東西；會連帶影響別的東西的位置時，先說或先問。**
- 2026-11-14（介面改版，使用者要求）：離開頁卡片上「你已離開會議」上面的 logo 拿掉，其他不動（卡片少了 logo 變矮，仍然置中）。logo 圖形（`LogoMark`）現在只剩找不到會議頁的卡片在用；使用者只指了離開頁，那一頁問過使用者後決定留著。
- 2026-11-14（介面改版，使用者要求）：找不到會議頁（「請檢查會議代碼」）卡片上的 logo 也拿掉（先前問過時使用者說留著，後來改變主意）。到這裡畫面上已經沒有 logo 與產品名；`Logo.tsx`（`Logo`、`LogoMark`）沒有畫面在用，先留著，瀏覽器分頁的小圖示（`icon.svg`、`favicon.ico`）沒動。
- 2026-11-14（使用者決定）：介面改完後使用者說「可以重新部署了」→ 跑完整測試後把網站部署到 Vercel 正式環境（https://yiqi-kaihui.vercel.app 現在是「墨紙」介面）。沒有 commit（使用者沒說）。
- 2026-11-14（使用者決定）：部署後發現準備就緒卡片的會議連結在正式網站斷成兩行，使用者選「修成一行」。只改那一列的樣式（卡片大小、位置、其他內容都不動），修好後先問使用者要不要部署。
- 2026-11-14（使用者決定）：準備就緒卡片連結的修正，使用者選「部署上線」→ 跑不花錢的測試後部署到 Vercel 正式環境（當天第二次部署）。還是沒有 commit（使用者沒說）。
- 2026-11-14（使用者決定）：使用者問要不要 commit，聽完說明後說「那就 commit 跟存進 git」→ 存成兩個 commit，都在 main（和之前每個階段一樣；這個專案沒有設定遠端，所以沒有、也不能 push）：`stage 6: deployment files from 2026-11-12`（`.vercelignore`、`translator/livekit.toml`，11/12 部署時新增後一直沒存）與 `ui: ink-and-paper redesign, deployed 2026-11-14`（其餘全部，含 11/12 寫進 README／CLAUDE.md 的部署紀錄）。階段 6 的進度表仍寫「未開始」（上一個對話部署後沒有做完回報與驗收），這次沒有動它。
- 2026-11-18（階段 6）：使用者回報「手機瀏覽器也能加入、選語言並聽到翻譯 正常」→ 階段 6 標成完成，commit `stage 6: deploy`。驗收第 2 項（不同網路）以使用者照步驟（手機用行動網路）測的結果為準：LiveKit 免費方案沒有 Analytics API，回報時雲端 Agent 已睡著、`lk agent logs` 也看不到那場會議，沒有其他方法另外確認。

## 已知問題
- 「你的會議已準備就緒」卡片的會議連結（2026-11-14 已修、已部署）：電腦寬度現在排成一行；剛按複製的 2 秒內，「已複製」出現佔了位置，連結尾端會先縮成「…」，之後恢復（複製到的仍是完整連結）；手機寬度照舊排成兩行。
- 新介面的字幕區：較舊的字幕變淡、上緣淡出，是樣式效果；名字標籤與講者標籤用半透明深色底加模糊（`backdrop-blur`），很舊的瀏覽器不支援模糊時只是沒有模糊。
- **免費方案的冷啟動**（階段 6）：沒有會議一陣子後，LiveKit 會關掉雲端的翻譯 Agent，下一場會議要 10–20 秒才進房（官方數字；剛部署完的自動檢查測到 3.7 秒，是因為 worker 還開著）。這段時間選了語言的人照規則聽原聲＋「無法翻譯」，Agent 一到自動切回；網頁 20 秒還沒看到 Agent 會請 `/api/translator`（30 秒內派過就不再派）。要沒有冷啟動得升級 LiveKit Ship 方案（每月 50 美元起）。閒置時 `lk agent status` 顯示 Sleeping（replicas 0/1/1）。
- **本機開發會接走正式網站的翻譯**（階段 6）：本機的 Agent（`pnpm run dev`、`pnpm run dev:agent`、`pnpm test:e2e`／`test:web`／`test:long`／`test:bad-key` 自動啟動的）開著時，正式網站的新會議也派給這台電腦的 Agent（實測 8 次都是），用的是本機正在改的程式和本機的 `translator/.env.local`；本機 Agent 一停，那些會議的翻譯中斷，約 10 秒後網頁自動叫回（這時派給雲端）。反過來，本機測試在本機 Agent 開著時都派給本機，不受雲端影響。要完全分開需要讓本機用不同的 Agent 名稱（規格外）。
- **LiveKit 免費 Build 方案的額度**（階段 6）：翻譯 Agent 每月 1,000 分鐘（Agent 一開會就進房，每場會議全程都算，約 16 小時的會議）、同時最多 5 場會議有翻譯、參與者每月 5,000 分鐘、下載流量 50 GB；用完就停（Agent 分鐘用完 → 大家聽原聲＋「無法翻譯」；參與者分鐘或流量用完 → 無法加入），每月 1 號重算，同一個使用者的所有免費專案共用。Vercel Hobby 只限個人、非商業用途。
- 正式網站的 Gemini 金鑰在 LiveKit Cloud 的 agent secrets：雲端 Agent 不會重讀 `.env.local`，換金鑰要 `lk agent update-secrets`（滾動重啟）；`pnpm test:bad-key` 只驗證本機的 Agent。
- 只分享正式網址 https://yiqi-kaihui.vercel.app：每次部署的專屬網址（`yiqi-kaihui-…-julian-f2c3.vercel.app`）有 Vercel 的部署保護，要登入 Vercel 才打得開。
- 兩個網頁幾乎同時請 `/api/translator` 叫回 Agent 時會派兩次（階段 6 實測一次，相差 0.1 秒），後到的 Agent 照重複 Agent 檢查自己離開，聽者沒有影響，只多用幾秒 Agent 時間。
- 翻譯 Agent 程式當掉（不是正常結束）時，LiveKit 約 20 秒後才把它移出並自動重新派送同一個工作（實測，見「已確認的細節」階段 5）；這 20 秒內 tx 音軌還在但沒聲音、不會走備援（聽者聽不到譯音）。
- **Gemini 免費額度下同時 6 組翻譯會有短暫中斷**：免費層的 30 分鐘長測額度錯誤 14 次，其中 8 次是某條連線開滿約 5 分鐘時被 Gemini 關掉；每次那一組翻譯的聽者改聽原聲＋「無法翻譯」15–46 秒後自動恢復，說話時最久 17 秒沒有譯音。**付費層（Tier 1）同樣的長測 0 次額度錯誤**，所以實際開會請用付費金鑰；看不到免費層是哪一項額度。
- 付費層的費用：30 分鐘、3 人輪流說話、同時 6 組翻譯約 2.2 美元（約 NT$71，Gemini 回報的 token 換算）；講者說話越多、同時翻譯的組數越多，費用越高（每組翻譯每分鐘說話約 0.037 美元）。預付餘額用完時，Gemini 會拒絕連線，聽者改聽原聲＋「無法翻譯」。
- Gemini 金鑰錯誤或額度用完時，講者麥克風開著的話，聽者 5 秒後才改播原聲（照備援規則，tx 音軌已撤下；這 5 秒沒有聲音）；金鑰改回後，Agent 最多約 2 秒發現、再接上 Gemini 才恢復；額度錯誤 15 秒後重試（還是不行再 30、60 秒）。額度用完在第一次長測實際遇到過（1011「You exceeded your current quota…」，分類為 quota）；免費層的每分鐘上限沒有公開的確切數字，很多人同時說話時仍可能遇到。
- 講者有聲音時才送給 Gemini：聲音很小（每 0.1 秒的音量 RMS 低於 250，約 -42 dBFS）時不會送，聽者那幾秒聽不到（tx 音軌還在，不會走備援）。瀏覽器麥克風預設開自動增益，一般說話遠高於門檻；e2e 與長測用的是 macOS 合成語音；使用者親自驗收（真人麥克風，三次）沒有回報聽不到譯音的情況。
- Gemini 在安靜時仍不停送回靜音（每組翻譯每秒約 64 KB 下載），Agent 收下後略過（Live Translate 的行為，沒辦法關掉）。
- 「Wi-Fi 連著但沒網路」改看 WebRTC 的 ICE 狀態（約 2 秒）；真的斷網時 Chrome 要幾秒才把 ICE 標成 disconnected，這段時間沒有實測（e2e 用改寫狀態模擬）。
- 手機瀏覽器切到背景的實際行為（iOS Safari 會暫停整個頁面）沒有在實機測過；e2e 只模擬 visibilitychange、CDP 凍結 25 秒、以及 livekit-client 收到 freeze 事件後自己斷線（會自動重新加入）。階段 6 的手機實測（2026-11-18 使用者回報正常）只測了加入、選語言、聽翻譯，沒有測切到背景。
- 每場 8 人的檢查在 token API：兩個人在第 8 個名額同時加入時，可能都拿到 token（多 1 人）；LiveKit 本身的上限沒有作用。
- livekit-client 2.19.0 有修正檔（`patches/livekit-client@2.19.0.patch`，兩個記憶體洩漏）：升級 livekit-client 時 pnpm 會提醒修正檔對不上版本，要確認新版有沒有修好、再決定刪掉或重做修正檔。
- 同一分頁進出會議時 JS heap 會慢慢多一點（10 次約 +1.8 MB），heap snapshot 顯示是瀏覽器編譯的程式碼與樣式快取，不是留著的會議物件；重新整理頁面就歸零。
- 翻譯 Agent 每 60 秒為每場會議記一行狀態（另每組翻譯一行），開發時 log 比較多；每場會議的 Agent 也每 2 秒讀一次 `translator/.env.local`（很小，沒有影響）。
- `pnpm test:web` 約 7 分鐘，會連真的 LiveKit Cloud、本機 Agent 與 Gemini（付費層每跑一次約 NT$6）；`pnpm test:long` 約 NT$71，要先停掉正在跑的 `pnpm run dev`（它自己啟動網站與 Agent）。花錢的測試先跟使用者說預估費用。
- 會議剛開始、翻譯 Agent 還沒進房的 2–5 秒內（雲端 Agent 冷啟動時 10–20 秒，見上面）就加入並選了語言的人，會短暫看到「無法翻譯」並聽原聲（符合規則：Agent 不在房間），Agent 的 tx 出現後自動切回。
- 同一個 Chrome 設定檔的視窗共用 localStorage（記住的名字與語言）；三人測試請用一般視窗、無痕視窗、訪客視窗各一個。
- 字幕一句一段靠 Gemini 的標點與講者停頓：Gemini 有時把好幾句用「、」連成一句、講者又一直沒停頓時，一段會很長（字幕區照樣捲到最新的字）；英文縮寫的句點（例如 `Mr. Smith`）會被當成句尾，換成新的一段（只影響分段，不影響內容）。
- 「翻譯自Z」與字幕的原文語言用講者自己選的語言：講者臨時改說別的語言時標示不會跟著變（翻譯本身照常，Gemini 自動偵測）；講者選錯語言，標示也跟著錯。只有選原文的講者用 Gemini 的偵測（最近 8 秒多數決），這個偵測在真人聲音上常判錯（使用者實測把中文判成越南文、英文；官方已知限制：重口音、相近語言、快速換語言），所以選原文的講者可能被標成別的語言。名字列用每段第一則字幕帶的語言。
- 譯音講到一半停好幾秒才繼續（使用者實測「你聽…得到我嗎」）：原因是送給 Gemini 的聲音比譯音早停，已改成等譯音講完才停（見「已確認的細節」）。用合成語音驗證過（含 12 分鐘長測）；使用者 2026-11-11 用真人聲音重測約 4 分鐘沒有再遇到（Agent 紀錄也沒有句中停頓），更長的會議還沒有真人測過。Gemini 自己仍會在句子中間停：短句約 0.5–0.7 秒；講者一直在說話時也會停約 2 秒，日文、韓文這類動詞在句尾的語言翻成英文或中文時最明顯（要等講者把句子講完才翻得出後半句，同步口譯本來的現象，改不了）。再發生時 Agent log 會記「translation paused …s in the middle of a sentence」和是哪一種（看法見「卡頓的紀錄怎麼看」），請記下時間。
- 講者說完後，翻譯 Agent 會繼續送麥克風的聲音到 Gemini 把譯音講完（通常說完後 4–5 秒，以前是 2 秒；最後一段譯文沒有句尾標點時再多約 2.5 秒，中文翻英文常這樣），所以費用比 30 分鐘長測報告的數字高約一成（12 分鐘長測實測：送出比例 35–39%，以前 30–36%），短句多的會議更多；雜音打開送音後要 4 秒才關（以前 2 秒）。
- 換線（約每 9 分鐘）改成舊連線送靜音到講完才關：12 分鐘長測實際遇到 6 次，都在停頓時換線、沒有斷線。之後補上的「句子沒講完時等到 4 秒」與卡頓紀錄的新分類，只有單元測試、3 分鐘長測（沒有遇到換線）和兩個端對端測試驗證，沒有再跑一次 12 分鐘長測。
- 正在聽 AI 譯音時的說話亮框跟著「譯音的聲音」（講者開口後約 3 秒），講者開著鏡頭時 LiveKit 的「正在說話」也會讓它亮；瀏覽器不讓網頁分析聲音（AudioContext 開不了）時，講者關鏡頭就沒有亮框。
- 長測報告裡每分鐘抽樣的瀏覽器 JS heap 會比以前高（12 分鐘約 21 → 39–44 MB）：是譯音亮框留下、還沒回收的垃圾，強制回收後持平（約 12–13 MB）。要看有沒有越用越多，看報告裡「強制回收後」那一行。
- 講者選原文時，我換語言後「翻譯自Z」會先顯示「翻譯中」，等講者再開口、有新字幕才顯示語言（講者選了語言就一直顯示那個語言）。
- （照規則，不是錯誤）我加入或換語言之前說過的話不會補上字幕：字幕從我開始聽那位講者的 AI 譯音才出現，換語言時舊字幕清空。
- 開 echo（`echoTargetLanguage: true`）時，講者說的已經是目標語言的部分，背景噪音可能讓譯音有雜音（官方已知限制）。
- 會前預覽沒有麥克風音量指示（規格沒有），要確認麥克風有沒有收到聲音，請進會議後由另一個視窗聽。
- Code 分頁的預覽窗格不允許使用鏡頭／麥克風，在那裡只會看到「無法使用鏡頭和麥克風」的說明；親自測試請用自己的 Chrome。
- `pnpm install` 會提示「Ignored build scripts: unrs-resolver」（pnpm 10 預設擋套件的安裝腳本），目前 lint 與 build 不受影響。

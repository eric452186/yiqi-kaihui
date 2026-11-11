import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page, type PlaywrightWorkerArgs } from "@playwright/test";
import {
  MEETING_PATH,
  agentProcessIds,
  chooseLanguage,
  joinFromPreJoin,
  listParticipants,
} from "../e2e/helpers";
import { writeTurnTakingWav } from "./turnTakingAudio";

/**
 * 階段 5 長時間測試（`pnpm test:long`）：模擬 30 分鐘、3 種語言的會議。
 * 三個人（中文、英文、日文）各用一個 Chrome，假麥克風輪流念自己的語言（每分鐘每人約 20 秒），
 * 每個人聽自己的語言 → 同時 6 組翻譯（Gemini）。記錄延遲、重連次數、備援、最長中斷、
 * Agent 與瀏覽器的記憶體，寫成 docs/long-test-report.md。
 */

const MINUTES = Number(process.env.LONG_TEST_MINUTES ?? 30);
const PERIOD_SEC = 60;
const RESULTS_DIR = path.resolve("test-results/long");
const METRICS_FILE = path.join(RESULTS_DIR, "agent-metrics.jsonl");
const REPORT_FILE = path.resolve(MINUTES >= 30 ? "docs/long-test-report.md" : "test-results/long/long-test-report.md");

const PEOPLE = [
  {
    name: "小美（中文）",
    language: "繁體中文",
    langCode: "zh-Hant",
    voice: "Meijia",
    leadSec: 0,
    text:
      "大家好，今天我們來討論新產品的上市計畫。首先請大家看一下這一季的銷售數字，" +
      "和去年同期相比，營收成長了百分之二十。接下來，我們要決定下個月在哪些城市舉辦發表會。",
  },
  {
    name: "Emily（英文）",
    language: "英文",
    langCode: "en",
    voice: "Samantha",
    leadSec: 20,
    text:
      "Good morning, everyone. Today we will review the launch plan for our new product. " +
      "First, please look at the sales numbers for this quarter. Compared with the same period last year, " +
      "revenue grew by twenty percent. Next, we need to decide which cities will host the launch events.",
  },
  {
    name: "健太（日文）",
    language: "日文",
    langCode: "ja",
    voice: "Kyoko",
    leadSec: 40,
    text:
      "皆さん、おはようございます。今日は新製品の発売計画について話し合います。" +
      "まず、今四半期の売上を見てください。昨年の同じ時期と比べて、売上は二十パーセント伸びました。" +
      "次に、来月どの都市で発表会を開くかを決めましょう。",
  },
] as const;

/** 每個瀏覽器裡的記錄器：每 250 毫秒看每位講者是否在說話、我聽到的譯音音量、聽音模式。 */
function installRecorder() {
  type SpeakerRecord = {
    name: string;
    latencies: number[];
    fallbacks: number;
    maxSilentWhileSpeakingMs: number;
    notTranslatedWhileSpeakingMs: number;
    speakingMs: number;
    onset: number | null;
    heardSinceOnset: boolean;
    lastSpeakingAt: number;
    lastHeardAt: number;
    prevMode: string;
  };
  const w = window as unknown as {
    __yiqiDebug: { room: import("livekit-client").Room };
    __long: {
      speakers: Record<string, SpeakerRecord>;
      reconnecting: number;
      disconnected: number;
      heapMB: number[];
      captionIds: string[];
    };
  };
  const room = w.__yiqiDebug.room;
  const state = { speakers: {} as Record<string, SpeakerRecord>, reconnecting: 0, disconnected: 0, heapMB: [] as number[], captionIds: [] as string[] };
  w.__long = state;
  room.on("connectionStateChanged", (connection) => {
    if (connection === "reconnecting") state.reconnecting++;
    if (connection === "disconnected") state.disconnected++;
  });

  const context = new AudioContext();
  void context.resume();
  const analysers = new Map<string, { analyser: AnalyserNode; data: Float32Array<ArrayBuffer> }>();
  const levelOf = (track: MediaStreamTrack): number => {
    let entry = analysers.get(track.id);
    if (!entry) {
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(new MediaStream([track])).connect(analyser);
      entry = { analyser, data: new Float32Array(2048) };
      analysers.set(track.id, entry);
    }
    entry.analyser.getFloatTimeDomainData(entry.data);
    let peak = 0;
    for (const value of entry.data) peak = Math.max(peak, Math.abs(value));
    return peak;
  };

  setInterval(() => {
    const now = Date.now();
    const rows = new Map(
      [...document.querySelectorAll('[data-testid="debug-speaker"]')].map((element) => [
        element.getAttribute("data-identity") ?? "",
        element.getAttribute("data-listening") ?? "",
      ]),
    );
    for (const segment of document.querySelectorAll('[data-testid="caption-segment"]')) {
      const id = segment.getAttribute("data-segment-id") ?? "";
      if (id && !state.captionIds.includes(id)) state.captionIds.push(id);
    }
    for (const person of room.remoteParticipants.values()) {
      if (person.isAgent) continue;
      const s = (state.speakers[person.identity] ??= {
        name: person.name ?? person.identity,
        latencies: [],
        fallbacks: 0,
        maxSilentWhileSpeakingMs: 0,
        notTranslatedWhileSpeakingMs: 0,
        speakingMs: 0,
        onset: null,
        heardSinceOnset: false,
        lastSpeakingAt: 0,
        lastHeardAt: 0,
        prevMode: "",
      });
      const mode = rows.get(person.identity) ?? "";
      if (mode === "fallback" && s.prevMode !== "fallback") s.fallbacks++;
      s.prevMode = mode;

      let level = 0;
      for (const agent of room.remoteParticipants.values()) {
        if (!agent.isAgent) continue;
        for (const publication of agent.audioTrackPublications.values()) {
          const track = publication.track?.mediaStreamTrack;
          if (track && publication.isSubscribed && publication.trackName.startsWith(`tx:${person.identity}:`)) {
            level = Math.max(level, levelOf(track));
          }
        }
      }
      const heard = level > 0.02;
      if (heard) s.lastHeardAt = now;

      if (person.isSpeaking) {
        if (now - s.lastSpeakingAt > 1_500) {
          s.onset = now;
          s.heardSinceOnset = false;
        }
        s.lastSpeakingAt = now;
        s.speakingMs += 250;
        if (mode !== "translation") s.notTranslatedWhileSpeakingMs += 250;
      }
      if (s.onset !== null && !s.heardSinceOnset && heard) {
        const latency = now - s.onset;
        if (latency < 15_000) s.latencies.push(latency);
        s.heardSinceOnset = true;
      }
      // 講者一直在說話、正在聽 AI 譯音，卻很久沒聽到譯音＝翻譯中斷（開口後先給 4 秒延遲）。
      const activelySpeaking = now - s.lastSpeakingAt < 1_500;
      if (activelySpeaking && mode === "translation" && s.onset !== null && now - s.onset > 4_000) {
        const silent = now - Math.max(s.lastHeardAt, s.onset + 4_000);
        s.maxSilentWhileSpeakingMs = Math.max(s.maxSilentWhileSpeakingMs, silent);
      }
    }
  }, 250);

  setInterval(() => {
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    if (memory) state.heapMB.push(Math.round((memory.usedJSHeapSize / 2 ** 20) * 10) / 10);
  }, 60_000);
}

type PageSummary = {
  speakers: Record<
    string,
    {
      name: string;
      latencies: number[];
      fallbacks: number;
      maxSilentWhileSpeakingMs: number;
      notTranslatedWhileSpeakingMs: number;
      speakingMs: number;
    }
  >;
  reconnecting: number;
  disconnected: number;
  heapMB: number[];
  captionIds: string[];
};

/**
 * 這個分頁的 JS 記憶體（MB），先強制回收（GC）三次再量：每分鐘抽樣的數字會包含還沒回收的
 * 垃圾，要看有沒有東西一直留著，得看回收後的。
 */
async function heapAfterGcMB(page: Page): Promise<number> {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Performance.enable");
    for (let i = 0; i < 3; i++) {
      await session.send("HeapProfiler.collectGarbage");
      await page.waitForTimeout(200);
    }
    const { metrics } = await session.send("Performance.getMetrics");
    const used = metrics.find((metric) => metric.name === "JSHeapUsedSize")?.value ?? 0;
    return Math.round((used / 2 ** 20) * 10) / 10;
  } finally {
    await session.detach();
  }
}

function agentRssMB(): number {
  const ids = agentProcessIds();
  if (ids.length === 0) return 0;
  const out = execFileSync("ps", ["-o", "rss=", "-p", ids.join(",")], { encoding: "utf8" });
  const kb = out
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((value) => Number.isFinite(value) && value > 0)
    .reduce((sum, value) => sum + value, 0);
  return Math.round((kb / 1024) * 10) / 10;
}

function percentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1))];
}

const sec = (ms: number | null) => (ms === null ? "—" : (ms / 1000).toFixed(1));

async function launchPerson(playwright: PlaywrightWorkerArgs["playwright"], person: (typeof PEOPLE)[number], index: number) {
  const { file, speechSec } = writeTurnTakingWav(person.text, person.voice, person.leadSec, PERIOD_SEC, `yiqi-long-${index}.wav`);
  const browser: Browser = await playwright.chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${file}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const context = await browser.newContext({
    baseURL: "http://localhost:3000",
    locale: "zh-TW",
    viewport: { width: 1280, height: 720 },
    permissions: ["camera", "microphone"],
  });
  const page = await context.newPage();
  return { browser, page, speechSec };
}

test(`長時間測試：${MINUTES} 分鐘、3 種語言、6 組翻譯`, async ({ playwright }) => {
  test.setTimeout((MINUTES + 15) * 60_000);
  mkdirSync(RESULTS_DIR, { recursive: true });
  // 這次的 Agent 統計（webServer 啟動時已設定 TRANSLATOR_METRICS_FILE）：只讀這場會議的。
  const startedAt = new Date();

  const people = [];
  for (const [index, person] of PEOPLE.entries()) people.push({ ...person, ...(await launchPerson(playwright, person, index)) });
  const host = people[0].page;
  await host.goto("/");
  await host.getByRole("button", { name: "發起會議" }).click();
  await expect(host).toHaveURL(MEETING_PATH);
  const code = MEETING_PATH.exec(new URL(host.url()).pathname)![1];

  for (const person of people) {
    await person.page.goto(`/${code}?debug=1`);
    await joinFromPreJoin(person.page, person.name);
    await chooseLanguage(person.page, person.language);
  }
  await expect
    .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), { timeout: 30_000 })
    .toBe(true);
  const identities = new Map((await listParticipants(code)).filter((p) => !p.isAgent).map((p) => [p.identity, p.name]));
  // 6 條譯音音軌都出現（每位講者 × 另外兩種語言）。
  await expect
    .poll(async () => (await listParticipants(code)).filter((p) => p.isAgent).flatMap((p) => p.trackNames).length, {
      timeout: 90_000,
    })
    .toBeGreaterThanOrEqual(6);
  for (const person of people) await person.page.evaluate(installRecorder);
  const heapAtStart: number[] = [];
  for (const person of people) heapAtStart.push(await heapAfterGcMB(person.page));

  const rss: { minute: number; mb: number }[] = [{ minute: 0, mb: agentRssMB() }];
  const t0 = Date.now();
  while (Date.now() - t0 < MINUTES * 60_000) {
    await host.waitForTimeout(Math.min(30_000, MINUTES * 60_000 - (Date.now() - t0)));
    const minute = Math.round(((Date.now() - t0) / 60_000) * 10) / 10;
    const mb = agentRssMB();
    rss.push({ minute, mb });
    const agents = (await listParticipants(code).catch(() => [])).filter((p) => p.isAgent);
    console.log(
      `[${minute} 分] Agent ${agents.length} 個、譯音音軌 ${agents.flatMap((p) => p.trackNames).length} 條、Agent 記憶體 ${mb} MB`,
    );
  }

  const summaries: { person: (typeof people)[number]; summary: PageSummary }[] = [];
  for (const person of people) {
    summaries.push({ person, summary: await person.page.evaluate(() => (window as unknown as { __long: PageSummary }).__long) });
  }
  const heapAtEnd: number[] = [];
  for (const person of people) heapAtEnd.push(await heapAfterGcMB(person.page));

  // ── Agent 的統計（JSON lines，只取這場會議）──
  const events = existsSync(METRICS_FILE)
    ? readFileSync(METRICS_FILE, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((event) => event.room === code && Number(event.ts) * 1000 >= startedAt.getTime())
    : [];
  const count = (name: string) => events.filter((event) => event.event === name).length;
  const goAways = count("go_away");
  const switches = events.filter((event) => event.event === "switch");
  const drops = count("drop");
  const fatals = count("fatal");
  const outageUnpublishes = events.filter((event) => event.event === "unpublished" && String(event.why).startsWith("Gemini connection")).length;
  const lkReconnects = count("lk_reconnecting");
  const statuses = events.filter((event) => event.event === "status");
  const jobRss = statuses.map((event) => Number(event.rss_mb)).filter((value) => value > 0);
  const latencyByPair = new Map<string, number[]>();
  for (const event of events.filter((e) => e.event === "latency")) {
    const key = `${identities.get(String(event.speaker)) ?? event.speaker} → ${event.target}`;
    if (!latencyByPair.has(key)) latencyByPair.set(key, []);
    latencyByPair.get(key)!.push(Number(event.sec) * 1000);
  }

  // ── 聽者端 ──
  type PairRow = { pair: string; latencies: number[]; fallbacks: number; maxSilent: number; notTranslated: number; speaking: number };
  const pairs: PairRow[] = [];
  for (const { person, summary } of summaries) {
    for (const speaker of Object.values(summary.speakers)) {
      pairs.push({
        pair: `${speaker.name} → ${person.name}（${person.langCode}）`,
        latencies: speaker.latencies,
        fallbacks: speaker.fallbacks,
        maxSilent: speaker.maxSilentWhileSpeakingMs,
        notTranslated: speaker.notTranslatedWhileSpeakingMs,
        speaking: speaker.speakingMs,
      });
    }
  }
  const maxSilentMs = Math.max(0, ...pairs.map((row) => row.maxSilent));
  const totalFallbacks = pairs.reduce((sum, row) => sum + row.fallbacks, 0);
  const atTen = rss.find((sample) => sample.minute >= Math.min(10, MINUTES / 3)) ?? rss[0];
  const last = rss[rss.length - 1];
  const rssGrowth = Math.round((last.mb - atTen.mb) * 10) / 10;
  const browserReconnects = summaries.map(({ person, summary }) => `${person.name} ${summary.reconnecting} 次`).join("、");

  const criteria = [
    { item: "翻譯沒有長時間中斷（講者說話時最久多久沒聽到譯音）", result: `${sec(maxSilentMs)} 秒`, pass: maxSilentMs < 10_000, rule: "< 10 秒" },
    { item: "沒有改播原聲（「無法翻譯」）", result: `${totalFallbacks} 次`, pass: totalFallbacks === 0, rule: "0 次" },
    {
      item: "Gemini 換線都接上",
      result: `goAway ${goAways} 次、換線 ${switches.length} 次（停頓時 ${switches.filter((e) => e.at_pause).length}）、意外斷線 ${drops}、無法翻譯的錯誤 ${fatals}`,
      pass: switches.length === goAways && fatals === 0,
      rule: "換線＝goAway、錯誤 0",
    },
    {
      item: "Agent 記憶體沒有越用越多",
      result: `第 ${atTen.minute} 分 ${atTen.mb} MB → 第 ${last.minute} 分 ${last.mb} MB（${rssGrowth >= 0 ? "+" : ""}${rssGrowth} MB）`,
      pass: rssGrowth < 50,
      rule: "增加 < 50 MB",
    },
  ];

  const lines: string[] = [];
  lines.push(`# ${MINUTES} 分鐘長測報告（階段 5）`, "");
  lines.push(`- 測試時間：${startedAt.toLocaleString("zh-TW", { hour12: false })}，長度 ${MINUTES} 分鐘（\`pnpm test:long\`，原始資料在 \`test-results/long/\`）`);
  lines.push(`- 會議：3 人各用一個 Chrome（假鏡頭＋假麥克風），每人每分鐘輪流念約 ${people.map((p) => p.speechSec).join("／")} 秒自己的語言，聽自己的語言 → 同時 6 組 Gemini 翻譯`);
  lines.push(`  - ${people.map((p) => `${p.name}：說 ${p.voice}（macOS say）、選「${p.language}」`).join("\n  - ")}`);
  lines.push("- 環境：本機 `pnpm run dev`（網站與翻譯 Agent 都是開發模式）、LiveKit Cloud、Gemini 3.5 Live Translate", "");
  lines.push("## 結論", "", "| 項目 | 結果 | 標準 | 判定 |", "|---|---|---|---|");
  for (const c of criteria) lines.push(`| ${c.item} | ${c.result} | ${c.rule} | ${c.pass ? "通過" : "**未通過**"} |`);
  lines.push("", "## 延遲", "");
  lines.push("Agent 端＝講者開口（音量）到 Gemini 送回第一段譯音；聽者端＝講者格子亮框到聽到譯音（含 LiveKit 傳輸，亮框本身約晚 0.3 秒）。", "");
  lines.push("| 翻譯組（講者 → 語言） | Agent 端 p50／p95／最大（秒） | 句數 |", "|---|---|---|");
  for (const [pair, values] of [...latencyByPair.entries()].sort()) {
    lines.push(`| ${pair} | ${sec(percentile(values, 50))}／${sec(percentile(values, 95))}／${sec(Math.max(...values))} | ${values.length} |`);
  }
  lines.push("", "| 講者 → 聽者 | 聽者端 p50／p95（秒） | 句數 | 說話時最久沒聽到譯音（秒） | 說話時不是 AI 譯音的時間（秒） | 改播原聲次數 |", "|---|---|---|---|---|---|");
  for (const row of pairs) {
    lines.push(
      `| ${row.pair} | ${sec(percentile(row.latencies, 50))}／${sec(percentile(row.latencies, 95))} | ${row.latencies.length} | ${sec(row.maxSilent)} | ${sec(row.notTranslated)} | ${row.fallbacks} |`,
    );
  }
  lines.push("", "## 重連次數", "");
  lines.push(`- Gemini：goAway ${goAways} 次、換線 ${switches.length} 次（在停頓時 ${switches.filter((e) => e.at_pause).length} 次、到期前強制 ${switches.filter((e) => !e.at_pause).length} 次；先開新連線 ${switches.filter((e) => e.mode !== "reconnect").length} 次、開不了改成關舊的再重連 ${switches.filter((e) => e.mode === "reconnect").length} 次；換線時新連線被拒 ${count("switch_retry")} 次）、意外斷線 ${drops} 次、斷線太久撤下譯音 ${outageUnpublishes} 次、無法翻譯的錯誤 ${fatals} 次`);
  lines.push(`- LiveKit：瀏覽器重新連線 ${browserReconnects}；Agent 重新連線 ${lkReconnects} 次`);
  lines.push(`- 字幕：${summaries.map(({ person, summary }) => `${person.name} 看到 ${summary.captionIds.length} 段`).join("、")}`, "");
  // 每一次 Gemini 出錯：Gemini 自己的原因（已遮掉金鑰）與那組翻譯多久恢復（重新發布譯音）。
  const pairName = (event: Record<string, unknown>) =>
    `${identities.get(String(event.speaker)) ?? event.speaker} → ${event.target}`;

  // 譯音的連續性（2026-11-11 親自驗收後加的量測）：譯音有沒有在一句話中間停住、換線時舊連線
  // 有沒有把句子講完、翻譯 Agent 自己有沒有停住。
  const pauses = events.filter((event) => event.event === "mid_sentence_pause");
  const pausesOf = (kind: string) => pauses.filter((event) => event.kind === kind);
  const heldBack = pausesOf("held_back");
  const stallPauses = pausesOf("stall");
  const midSentenceSwitches = switches.filter((event) => event.mid_sentence === true);
  const outputLags = count("output_lag");
  const forcedStops = count("forced_stream_end");
  const finalSessions =
    (statuses[statuses.length - 1] as { sessions?: Record<string, unknown>[] } | undefined)?.sessions ?? [];
  const openEndings = finalSessions.reduce((sum, row) => sum + Number(row.open_endings ?? 0), 0);
  const loopStalls = events.filter((event) => event.event === "loop_stall");
  lines.push("## 譯音的連續性", "");
  const longest = (list: Record<string, unknown>[]) =>
    list.length > 0 ? `，最久 ${Math.max(...list.map((event) => Number(event.sec))).toFixed(1)} 秒` : "";
  lines.push(
    `- 停止送音時 Gemini 還沒把句子講完、結尾晚到（使用者 2026-11-11 聽到的卡頓）：${heldBack.length} 次${longest(heldBack)}` +
      `；講完 20 秒 Gemini 還在翻、強制停止送音：${forcedStops} 次`,
  );
  lines.push(
    `- 送音沒停、譯音卻在一句話中間停 1.5 秒以上（Gemini 自己的停頓，例如等日文句尾的動詞）：${stallPauses.length} 次${longest(stallPauses)}；` +
      `講者自己在句子中間停頓：${pausesOf("speaker_pause").length} 次`,
  );
  lines.push(
    `- 譯文最後一句沒有句尾標點（Gemini 安靜 4 秒後才停止送音，不算卡頓；下一次發言從新的一句開始）：${openEndings} 次`,
  );
  lines.push(
    `- 換線 ${switches.length} 次，舊連線停在句子中間的有 ${midSentenceSwitches.length} 次` +
      (midSentenceSwitches.length > 0 ? `（${midSentenceSwitches.map(pairName).join("、")}）` : "（每次都把句子講完才關）"),
  );
  lines.push(
    `- 譯音送進會議比 Gemini 送出晚 1.5 秒以上的警告：${outputLags} 次；翻譯 Agent 自己停住 1 秒以上：${loopStalls.length} 次` +
      (loopStalls.length > 0 ? `（最久 ${Math.max(...loopStalls.map((event) => Number(event.sec))).toFixed(1)} 秒）` : ""),
    "",
  );
  const incidents = events
    .filter((event) => event.event === "fatal" || event.event === "drop")
    .map((event) => {
      const at = Number(event.ts) * 1000;
      const samePair = (other: Record<string, unknown>) =>
        other.speaker === event.speaker && other.target === event.target && Number(other.ts) * 1000 > at;
      const unpublished = events.find((other) => other.event === "unpublished" && samePair(other));
      const back = events.find((other) => other.event === "published" && samePair(other));
      let recovery = "測試結束前沒有恢復";
      if (event.event === "drop" && (!unpublished || Number(unpublished.ts) * 1000 - at > 10_000)) {
        recovery = "5 秒內接回（譯音沒有撤下）";
      } else if (back) {
        recovery = `${((Number(back.ts) * 1000 - at) / 1000).toFixed(1)} 秒後恢復`;
      }
      return {
        minute: ((at - startedAt.getTime()) / 60_000).toFixed(1),
        pair: pairName(event),
        what: event.event === "fatal" ? `無法翻譯的錯誤（${event.kind}）` : `意外斷線（${event.reason}）`,
        detail: `${event.code ?? ""} ${String(event.detail ?? "")}`.trim().replace(/\|/g, "／") || "—",
        recovery,
      };
    });
  lines.push("## Gemini 錯誤與恢復", "");
  if (incidents.length === 0) {
    lines.push("（沒有）", "");
  } else {
    lines.push("| 時間（第幾分） | 翻譯組 | 狀況 | Gemini 回的原因 | 恢復 |", "|---|---|---|---|---|");
    for (const row of incidents) lines.push(`| ${row.minute} | ${row.pair} | ${row.what} | ${row.detail} | ${row.recovery} |`);
    lines.push("");
  }
  // 沒聲音時不送（2026-11-11）：最後一次 Agent 狀態裡每組翻譯的統計。
  type SessionSummary = Record<string, unknown> & { speaker: string; target: string };
  const lastStatus = statuses[statuses.length - 1] as { sessions?: SessionSummary[] } | undefined;
  const sessionRows = lastStatus?.sessions ?? [];
  lines.push("## 送給 Gemini 的音訊（講者有聲音時才送）", "");
  if (sessionRows.length === 0) {
    lines.push("（沒有 Agent 狀態資料）", "");
  } else {
    lines.push(
      "收到的講者音訊中實際送給 Gemini 的比例（其餘是安靜，不送、不算用量）；Gemini 在安靜時仍持續送回靜音，超過 1 秒的靜音不播放（略過的秒數）。",
      "",
      "| 翻譯組（講者 → 語言） | 送出比例 | 開始送的次數 | 送出「這段結束」的次數 | 略過的靜音（秒） | 譯音片段 | 句中停頓 | 譯音最多落後（秒） |",
      "|---|---|---|---|---|---|---|---|",
    );
    for (const row of [...sessionRows].sort((a, b) => pairName(a).localeCompare(pairName(b)))) {
      const ratio = typeof row.sent_ratio === "number" ? `${Math.round(row.sent_ratio * 100)}%` : "—";
      const skipped = typeof row.silence_skipped === "number" ? (row.silence_skipped * 0.25).toFixed(0) : "—";
      lines.push(
        `| ${pairName(row)} | ${ratio} | ${row.gate_opens ?? "—"} | ${row.stream_ends ?? "—"} | ${skipped} | ${row.audio_out ?? "—"} | ${row.mid_sentence_pauses ?? "—"} | ${row.max_output_lag ?? "—"} |`,
      );
    }
    lines.push("");
    // 付費層的費用：Gemini 每則 usageMetadata 回報的 token（官方價格 2026-11：輸入每百萬 3.50 美元、輸出 21.00 美元）。
    const tokensIn = sessionRows.reduce((sum, row) => sum + Number(row.tokens_in ?? 0), 0);
    const tokensOut = sessionRows.reduce((sum, row) => sum + Number(row.tokens_out ?? 0), 0);
    const usd = (tokensIn * 3.5 + tokensOut * 21) / 1_000_000;
    lines.push("## 用量與費用（Gemini 回報的 token）", "");
    lines.push(
      "依 Gemini 每則 `usageMetadata` 加總（付費層計費的依據；每秒聲音約 25 個 token）。價格：輸入每百萬 token 3.50 美元、輸出 21.00 美元（官方價格頁，2026-11）；台幣以 1 美元約 32 元估算。",
      "",
      "| 翻譯組（講者 → 語言） | 輸入 token | 輸出 token | 約多少美元 |",
      "|---|---|---|---|",
    );
    for (const row of [...sessionRows].sort((a, b) => pairName(a).localeCompare(pairName(b)))) {
      const rowUsd = (Number(row.tokens_in ?? 0) * 3.5 + Number(row.tokens_out ?? 0) * 21) / 1_000_000;
      lines.push(`| ${pairName(row)} | ${row.tokens_in ?? "—"} | ${row.tokens_out ?? "—"} | ${rowUsd.toFixed(3)} |`);
    }
    lines.push(`| **合計** | ${tokensIn} | ${tokensOut} | **${usd.toFixed(2)}（約 NT$${Math.round(usd * 32)}）** |`, "");
  }
  lines.push("## 記憶體", "");
  lines.push("Agent（這台電腦上翻譯 Agent 所有行程的 RSS 合計，每 30 秒）：", "", "| 分鐘 | MB |", "|---|---|");
  for (const sample of rss.filter((_, i) => i % 10 === 0 || i === rss.length - 1)) lines.push(`| ${sample.minute} | ${sample.mb} |`);
  if (jobRss.length > 0) {
    lines.push("", `這場會議的 Agent 工作行程（每 60 秒自己回報）：最小 ${Math.min(...jobRss)} MB、最大 ${Math.max(...jobRss)} MB、最後 ${jobRss[jobRss.length - 1]} MB。`);
  }
  lines.push("", `瀏覽器 JS heap（每分鐘抽樣，開始 → 結束，含還沒回收的垃圾）：${summaries.map(({ person, summary }) => `${person.name} ${summary.heapMB[0] ?? "—"} → ${summary.heapMB[summary.heapMB.length - 1] ?? "—"} MB`).join("、")}`);
  lines.push(
    "",
    `瀏覽器 JS heap（強制回收後，開始 → 結束）：${people.map((person, index) => `${person.name} ${heapAtStart[index]} → ${heapAtEnd[index]} MB`).join("、")}`,
  );
  lines.push("");
  writeFileSync(REPORT_FILE, lines.join("\n"));
  writeFileSync(
    path.join(RESULTS_DIR, "summary.json"),
    JSON.stringify(
      {
        code,
        minutes: MINUTES,
        criteria,
        rss,
        pairs,
        latencyByPair: Object.fromEntries(latencyByPair),
        goAways,
        switches: switches.length,
        midSentenceSwitches: midSentenceSwitches.length,
        midSentencePauses: pauses.length,
        heldBackEndings: heldBack.length,
        openEndings,
        forcedStops,
        loopStalls: loopStalls.length,
        heap: people.map((person, index) => ({
          name: person.name,
          samplesMB: summaries[index].summary.heapMB,
          afterGcMB: [heapAtStart[index], heapAtEnd[index]],
        })),
        drops,
        fatals,
        lkReconnects,
        sessions: sessionRows,
      },
      null,
      2,
    ),
  );
  console.log(lines.join("\n"));

  for (const person of people) await person.browser.close();
  for (const c of criteria) expect(c.pass, `${c.item}：${c.result}`).toBe(true);
});

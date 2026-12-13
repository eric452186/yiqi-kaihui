# YiQi KaiHui (譯起開會): Video Meetings with a Live AI Interpreter

**English** | [中文](README.zh-TW.md)

> A web video-meeting app for people who don't share a language: everyone picks the language they want to hear, and when someone speaks another language, a live AI interpreter (Gemini 3.5 Live Translate) says it in your language, with captions.


## Demo Video

[![Watch the demo video (3 min 3 s)](https://img.youtube.com/vi/vCYCPbjK1s4/hqdefault.jpg)](https://www.youtube.com/watch?v=vCYCPbjK1s4)

## Screenshots

| Choosing my language | Hearing a translation, with captions | Switching the listener to Japanese |
|---|---|---|
| ![The language panel](images/screen1.png) | ![A meeting with an AI translation and English captions](images/screen2.png) | ![The same Chinese speech translated into Japanese](images/screen3.png) |


## 1. The Problem and Who It Is For

| | |
|---|---|
| The situation | An online meeting where people speak different languages: Taiwanese students doing a project with exchange students, or a small team with members in Taiwan, Japan and the US. |
| Who uses it | Small groups (up to 8 people) who meet from a laptop or phone browser, with nothing to install and no account. |
| The problem today | A bilingual person has to interpret, which is slow and tiring, or everyone reads machine-translated captions while trying to listen and talk at the same time. |
| My goal | Everyone speaks their own language and hears the others in their own language, about 3 seconds later, with no setup. |
| Its strengths | Each listener picks their own language (13 languages). The AI voice keeps the speaker's tone, rhythm and pitch, and captions appear with it. People who share a language hear each other's real voice. If translation fails, the app plays the original voice and switches back by itself. It is online and works on phones. |

## 2. What It Does

- Start a meeting with one click and share its link (a code like `abc-defg-hij`); others join from any browser.
- Each person picks the language they want to hear, or "Original" (原文) for no translation.
- When someone speaks another language, you hear a live AI interpretation in your language, and their video tile shows "Translating from Chinese" (翻譯自中文).
- Captions in your language appear together with the AI voice, one sentence at a time.
- If translation is not available, you hear the original voice with a "Can't translate" (無法翻譯) label, and the translation comes back automatically.

## 3. How It Works

### System architecture

![System architecture](images/architecture.png)

The web app (Next.js on Vercel) only gives each person a LiveKit access token and calls the translator back if it leaves; it never handles audio. Voice and video travel through LiveKit Cloud (WebRTC). A translator agent (Python, LiveKit Agents, also on LiveKit Cloud) joins every meeting and, for each pair of a speaker and a language that someone wants to hear, keeps one Gemini 3.5 Live Translate session open over a WebSocket. Gemini returns translated speech and text, which the agent publishes into the meeting as an audio track `tx:<speaker>:<language>` and a caption stream; each browser subscribes only to the voice it should hear.

### Technologies and frameworks

| | What I used |
|---|---|
| Language | TypeScript (web app), Python 3.13 (translator agent) |
| Speech models and APIs | Gemini 3.5 Live Translate (`gemini-3.5-live-translate-preview`) through the Gemini Live API: speech-to-speech translation, plus transcripts of the speech and of the translation |
| LLM, agent or RAG | A real-time translator agent built with LiveKit Agents (no RAG) |
| User interface | Next.js 16, React 19, Tailwind CSS 4, LiveKit React hooks; my own "ink and paper" design |
| Other libraries and tools | LiveKit Cloud (WebRTC), livekit-client, livekit-server-sdk, websockets, Vitest, Playwright, pytest, ruff, pnpm, uv |
| Where it runs | Web app on Vercel; translator agent on LiveKit Cloud Agents (Mumbai region); developed on a MacBook Air |

### The hardest part

To save cost, the agent sends audio to Gemini only while someone is speaking. At first it stopped 2 seconds after the speaker finished, and in hands-on tests the translation sometimes stopped in the middle of a sentence for several seconds. Tests with about 60 sessions sent straight to Gemini showed why: Gemini holds back the last words until it receives more audio. Now the agent keeps sending until the translated voice has been quiet for 1.5 seconds (4 seconds if the sentence has not ended) and only then sends `audioStreamEnd`; after this change all 13 test sentences came out in one piece. Two more hard parts: Gemini ends each session about every 9 minutes, so the agent opens a new one with a resumption handle and switches over during a pause; and LiveKit only tells you who is speaking if you subscribe to that person, so the "Can't translate" fallback watches the speaker's microphone instead.

## 4. Results

- **What works well**: In a 30-minute test with three people speaking Chinese, English and Japanese (six translations at once, paid Gemini tier), the app never had to fall back to the original voice, the longest gap while someone was speaking was 2.8 s, all 18 session switches happened during pauses, and the agent's memory did not grow. A 12-minute test after later fixes had a longest gap of 1.0 s. Phone browsers (tested on mobile data) can join, pick a language and hear the translation. Full report (in Chinese): [docs/long-test-report.md](docs/long-test-report.md).
- **What does not work yet, and why**:
  - On the free Gemini tier, six translations at once hit the quota limits, and some translations stop for 15–46 s (the app falls back to the original voice), so real meetings need a paid key.
  - On the free LiveKit plan, the first meeting after a quiet period waits 10–20 s for the translator to start.
  - The AI voice can change after long pauses or pick the wrong gender (a known limit of the preview model), and Japanese or Korean to English pauses about 2 s in the middle of sentences, because the verb comes at the end.
  - Gemini's language detection is often wrong on real voices, so the "Translating from…" label uses the language the speaker picked.
  - The interface is only in Traditional Chinese, and a meeting holds at most 8 people.
- **Speed**: about 3 s from speech to translated voice (at the listener: median 1.5–3.2 s, 95th percentile 3.5–4.3 s in the 30-minute test).
- **Cost**: about US$2.2 for that 30-minute meeting (three speakers, six translations); audio is sent only while people are talking.
- **What I would add next**: a summary of the meeting in each person's language, a glossary for names and technical terms, and an English interface.

## 5. How to Run It

You need Node.js 20+ with pnpm, Python 3.11+ with [uv](https://docs.astral.sh/uv/), a [LiveKit Cloud](https://cloud.livekit.io) project (the free plan works) and a [Gemini API key](https://aistudio.google.com/apikey).

1. Install the packages and create the settings files: `pnpm run setup` (it copies `.env.example` to `.env.local` and `translator/.env.example` to `translator/.env.local`).
2. Put your own keys in them: `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in both files, and `GEMINI_API_KEY` in `translator/.env.local`. **Never upload `.env.local`.**
3. Run the web app and the translator together: `pnpm run dev`, then open http://localhost:3000 in Chrome.
4. To try it alone, use a normal window and an incognito window as two people, turn on the microphone in only one of them, and wear headphones.

Tests: `pnpm test` (web unit tests), `pnpm test:agent` (agent lint and tests) and `pnpm test:e2e` (end-to-end tests; they use real LiveKit and Gemini, so they cost a little). Deployment (Vercel and LiveKit Cloud) follows the original example's README in [docs/example-README.md](docs/example-README.md).

## 6. AI Tools Used

- **Claude Code** (Anthropic): I decided what the app should do and made the decisions on features, trade-offs and costs; Claude Code wrote most of the code stage by stage, ran the tests and deployed it, and I tested every stage by hand before accepting it. The specification, decision log and known issues are in [CLAUDE.md](CLAUDE.md) (in Chinese), and the commit history follows the stages.
- **Claude** (Anthropic, in the Claude app): helped write this README, draw the architecture diagram, and edit the demo video (cuts, subtitles and narration script).
- **Kokoro-82M** (open-source text-to-speech, run with sherpa-onnx): the English narrator in the demo video. The video says on screen and in the narration that this voice is AI.

## 7. References and Credits

- **Code from others**: [livekit-examples/gemini-live-translate](https://github.com/livekit-examples/gemini-live-translate) (MIT License), commit [`4fe4eac`](https://github.com/livekit-examples/gemini-live-translate/commit/4fe4eac4391807c2279b4167d99906a2a3676159). This project is built on it: I kept its translation core (the agent's router, Gemini session and audio pipeline, and the agent dispatch in the token API), changed it a lot, and replaced the whole web interface. The first commit in this repository imports the example unchanged (plus my specification in `CLAUDE.md`), so a diff from it shows everything I changed. The example's original README is in [docs/example-README.md](docs/example-README.md).
- **Documentation**: [Gemini Live Translate](https://aistudio.google.com/docs/live-api/live-translate), [Gemini Live session management](https://aistudio.google.com/docs/live-api/session-management), [Gemini Live API reference](https://aistudio.google.com/api-reference/live), [LiveKit docs](https://docs.livekit.io), [Next.js docs](https://nextjs.org/docs), [Vercel docs](https://vercel.com/docs)
- **Models and services**: Gemini 3.5 Live Translate (Google), LiveKit Cloud, Vercel
- **Data**: no dataset; the automated tests speak with synthetic macOS `say` voices (Meijia, Samantha, Kyoko)
- **Voices**: in the demo video, the Chinese and English speech in the meeting is my own voice; the narrator is an AI voice (Kokoro-82M); all translated voices are AI-generated by Gemini
- **Images and icons**: the logo and line icons were drawn as SVG for this project; fonts Noto Serif TC, Noto Sans TC, Manrope and JetBrains Mono (SIL Open Font License)
- **License**: MIT, inherited from the example (see [LICENSE](LICENSE))

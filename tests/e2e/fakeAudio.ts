import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 用 macOS 內建的語音（say 指令）把一段話念成聲音檔，給 Chrome 假麥克風播放（播完會重播），
 * 讓翻譯 Agent 有真的語音可以翻（階段 3 的翻譯測試；例如 Meijia＝台灣中文、Kyoko＝日文）。
 */
export function writeSpokenWav(text: string, voice: string, fileName: string): string {
  const file = join(tmpdir(), fileName);
  execFileSync("say", [
    "-v",
    voice,
    "--file-format=WAVE",
    "--data-format=LEI16@48000",
    "-o",
    file,
    text,
  ]);
  return file;
}

/**
 * 給 Chrome 假麥克風用的聲音檔（--use-file-for-fake-audio-capture，播完會重播）。
 * 模仿說話：音高在 140–260 Hz 之間變化、每秒約 4 個音節、句子之間有停頓，
 * 讓 LiveKit 判斷「正在說話」（純音會被瀏覽器的降噪當成雜音消掉）。
 */
export function writeSpeechLikeWav(seconds = 12, sampleRate = 48_000): string {
  const samples = seconds * sampleRate;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16); // fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(samples * 2, 40);

  let phase = 0;
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const sentence = t % 3; // 每 3 秒一句：說 2.4 秒、停 0.6 秒
    const talking = sentence < 2.4;
    const syllable = 0.5 - 0.5 * Math.cos(2 * Math.PI * 4 * t); // 每秒 4 個音節
    const f0 = 200 + 60 * Math.sin(2 * Math.PI * 0.7 * t) + 20 * Math.sin(2 * Math.PI * 3.1 * t);
    phase += (2 * Math.PI * f0) / sampleRate;
    let value = 0;
    for (let harmonic = 1; harmonic <= 6; harmonic++) {
      value += Math.sin(phase * harmonic) / harmonic;
    }
    const amplitude = talking ? 0.35 * syllable : 0;
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value * amplitude)) * 32767), 44 + i * 2);
  }

  const file = join(tmpdir(), "yiqi-e2e-speech.wav");
  writeFileSync(file, buffer);
  return file;
}

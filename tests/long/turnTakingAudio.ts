import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeSpokenWav } from "../e2e/fakeAudio";

/**
 * 長測用的假麥克風聲音：一個循環 periodSec 秒，前面 leadSec 秒安靜、接著一段 macOS `say`
 * 念的話、其餘安靜（Chrome 播完會重播）。三個人的 leadSec 錯開，就像輪流發言。
 */

const SAMPLE_RATE = 48_000;

function pcmOf(wavFile: string): Buffer {
  const wav = readFileSync(wavFile);
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const id = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === "data") return wav.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  throw new Error(`${wavFile} 沒有聲音資料`);
}

function wavHeader(dataBytes: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

/** 回傳聲音檔路徑與那段話的長度（秒）。 */
export function writeTurnTakingWav(
  text: string,
  voice: string,
  leadSec: number,
  periodSec: number,
  fileName: string,
): { file: string; speechSec: number } {
  const speech = pcmOf(writeSpokenWav(text, voice, `${fileName}.speech.wav`));
  const total = periodSec * SAMPLE_RATE * 2;
  const pcm = Buffer.alloc(total); // 全部是 0 = 安靜
  const start = leadSec * SAMPLE_RATE * 2;
  const length = Math.min(speech.length, total - start);
  speech.copy(pcm, start, 0, length);
  const file = join(tmpdir(), fileName);
  writeFileSync(file, Buffer.concat([wavHeader(total), pcm]));
  return { file, speechSec: Math.round((length / (SAMPLE_RATE * 2)) * 10) / 10 };
}

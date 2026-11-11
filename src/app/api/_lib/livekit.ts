import { AgentDispatchClient, RoomServiceClient } from "livekit-server-sdk";

/**
 * 伺服器端共用（只給 src/app/api 的 route 用；`_lib` 資料夾不會變成網址）：
 * LiveKit 金鑰從環境變數讀（根目錄 .env.local 或 Vercel 的環境變數），不會進前端程式。
 */

export interface LiveKitServerConfig {
  apiKey: string;
  apiSecret: string;
  /** wss://…（給瀏覽器連線） */
  serverUrl: string;
  /** https://…（給伺服器呼叫 LiveKit API） */
  httpUrl: string;
}

export function liveKitServerConfig(): LiveKitServerConfig | null {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const serverUrl = process.env.LIVEKIT_URL;
  if (!apiKey || !apiSecret || !serverUrl) return null;
  return { apiKey, apiSecret, serverUrl, httpUrl: serverUrl.replace(/^ws/, "http") };
}

export function roomService(config: LiveKitServerConfig): RoomServiceClient {
  return new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret);
}

export function dispatchService(config: LiveKitServerConfig): AgentDispatchClient {
  return new AgentDispatchClient(config.httpUrl, config.apiKey, config.apiSecret);
}

export const TOO_LARGE = Symbol("too large");

/**
 * 讀請求內容，最多 maxBytes 位元組（超過就停止讀取、回傳 TOO_LARGE），避免有人送超大的內容。
 * 沒有內容時回傳 null。
 */
export async function readBodyText(
  req: Request,
  maxBytes: number,
): Promise<string | null | typeof TOO_LARGE> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return TOO_LARGE;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export const NO_STORE = { "Cache-Control": "no-store" } as const;

import { Room, VideoPresets, type ReconnectPolicy } from "livekit-client";
import { TokenRequestError } from "@/lib/mediaErrors";
import { nextReconnectDelay } from "@/lib/reconnect";

/** 加入會議要用的設定：名字（token）與裝置（進房後由 LiveKit 依這些裝置開啟麥克風／鏡頭）。 */
export interface JoinSettings {
  name: string;
  micOn: boolean;
  camOn: boolean;
  micId: string;
  camId: string;
  speakerId: string;
}

/** 連上的會議：LiveKit Room，以及這次的 token（叫回翻譯 Agent 時證明自己在會議裡）。 */
export interface MeetingConnection {
  room: Room;
  token: string;
}

interface TokenResponse {
  token: string;
  serverUrl: string;
}

async function fetchToken(code: string, name: string): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetch("/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room: code, name }),
      cache: "no-store",
    });
  } catch {
    throw new TokenRequestError(0);
  }
  if (!response.ok) throw new TokenRequestError(response.status);
  return (await response.json()) as TokenResponse;
}

/** 斷線後的重連間隔與放棄時間（src/lib/reconnect.ts：約 3 分鐘才放棄，LiveKit 預設約 1 分鐘）。 */
const reconnectPolicy: ReconnectPolicy = {
  nextRetryDelayInMs: (context) => nextReconnectDelay(context.retryCount, context.elapsedMs),
};

/**
 * 取 token、建立 LiveKit Room 並連線（房間＝會議代碼）。連線成功才回傳；失敗時丟出錯誤
 * （用 classifyJoinError 轉成要顯示的中文提示）。麥克風／鏡頭在會議室畫面出現後才開啟。
 */
export async function connectToMeeting(code: string, settings: JoinSettings): Promise<MeetingConnection> {
  const { token, serverUrl } = await fetchToken(code, settings.name);

  const room = new Room({
    // 依畫面上格子的大小與是否看得見，自動調整收到的畫質（LiveKit 官方 meet 範例的設定）。
    adaptiveStream: true,
    dynacast: true,
    reconnectPolicy,
    // 用 exact 指定會前預覽選的裝置（只寫 deviceId 時 Chrome 可能開成別的鏡頭）。
    audioCaptureDefaults: settings.micId ? { deviceId: { exact: settings.micId } } : undefined,
    videoCaptureDefaults: {
      ...(settings.camId ? { deviceId: { exact: settings.camId } } : {}),
      resolution: VideoPresets.h720.resolution,
    },
    audioOutput: settings.speakerId ? { deviceId: settings.speakerId } : undefined,
  });

  try {
    // 不自動訂閱：要聽哪些聲音（講者原聲或某條 AI 譯音）由會議室的 useTranslationRouting 依
    // CLAUDE.md「語言規則」決定，鏡頭畫面也由它訂閱。自動訂閱會先收到所有聲音再取消，可能漏出原聲。
    await room.connect(serverUrl, token, { autoSubscribe: false });
  } catch (error) {
    await room.disconnect();
    throw error;
  }
  return { room, token };
}

/**
 * 請伺服器把翻譯 Agent 叫回這場會議（POST /api/translator，帶自己的 token 證明在會議裡）。
 * 伺服器會再確認 Agent 真的不在、最近沒派過才派送；失敗不影響會議（之後會再試）。
 */
export async function requestTranslator(code: string, token: string): Promise<void> {
  try {
    await fetch("/api/translator", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ room: code }),
      cache: "no-store",
    });
  } catch {
    // 網路不通：下次再試。
  }
}

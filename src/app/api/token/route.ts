import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AccessToken, RoomConfiguration, RoomAgentDispatch } from "livekit-server-sdk";
import { MAX_PARTICIPANTS, TRANSLATOR_AGENT_NAME } from "@/lib/config";
import { isRoomFull } from "@/lib/roomCapacity";
import { MAX_REQUEST_BYTES, parseJsonBody, parseTokenRequest } from "@/lib/tokenRequest";
import { NO_STORE, TOO_LARGE, liveKitServerConfig, readBodyText, roomService } from "../_lib/livekit";

// 範例的 token API，依 CLAUDE.md「LiveKit 約定」調整（階段 2）：
// - 房間名稱＝會議代碼；name＝會前預覽輸入的名字；identity＝伺服器產生的隨機 UUID。
// - 改用 POST＋JSON：名字不出現在網址裡，也就不會留在伺服器的存取紀錄。
// - 派送翻譯 Agent、每場上限、有效時間與權限沿用範例。
// 階段 5：請求內容最多 2 KB；每場 8 人上限改在這裡先查房間人數（LiveKit 的上限實測沒作用）。

const SESSION_TTL_SECONDS = 4 * 60 * 60; // 4h hard cap per grill Q21
const EMPTY_ROOM_TIMEOUT = 60; // close empty rooms after 60s
const DEPARTURE_TIMEOUT = 30; // close after last person leaves
// TRANSLATOR_AGENT_NAME（src/lib/config.ts）must match agent_name in
// translator/src/agent.py.

export async function POST(req: NextRequest) {
  const raw = await readBodyText(req, MAX_REQUEST_BYTES);
  if (raw === TOO_LARGE) {
    return NextResponse.json({ error: "Request body is too large" }, { status: 413 });
  }
  const body = parseJsonBody(raw, req.headers.get("content-length"));
  if (!body.ok) {
    return NextResponse.json({ error: body.error }, { status: body.status });
  }

  const parsed = parseTokenRequest(body.value);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { room, name } = parsed.value;

  const config = liveKitServerConfig();
  if (!config) {
    return NextResponse.json(
      { error: "LiveKit credentials not configured" },
      { status: 500 },
    );
  }

  // 每場最多 MAX_PARTICIPANTS 人（翻譯 Agent 不算）。房間還不存在（第一個人）或暫時查不到時
  // 照常發 token：連線本身仍由 LiveKit 決定。
  try {
    const participants = await roomService(config).listParticipants(room);
    if (isRoomFull(participants, MAX_PARTICIPANTS)) {
      return NextResponse.json({ error: "Room is full" }, { status: 409, headers: NO_STORE });
    }
  } catch {
    // not_found（新會議）或 LiveKit 暫時連不到
  }

  const at = new AccessToken(config.apiKey, config.apiSecret, {
    identity: randomUUID(),
    name,
    ttl: SESSION_TTL_SECONDS,
  });

  // Peer model (grill Q7): every participant can publish audio + video and
  // subscribe; can update their own attributes (used to broadcast their
  // chosen language to the agent + other peers).
  at.addGrant({
    roomJoin: true,
    room,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
    canUpdateOwnMetadata: true,
  });

  // Dispatch the Python translator agent when the room is created (grill Q9).
  // RoomConfiguration is only applied on first creation; subsequent token
  // mints for an existing room are ignored by LiveKit. So idempotent.
  // (If the agent leaves later, the page asks POST /api/translator to send it back.)
  at.roomConfig = new RoomConfiguration({
    agents: [
      new RoomAgentDispatch({
        agentName: TRANSLATOR_AGENT_NAME,
        metadata: JSON.stringify({ sessionId: room }),
      }),
    ],
    emptyTimeout: EMPTY_ROOM_TIMEOUT,
    departureTimeout: DEPARTURE_TIMEOUT,
    maxParticipants: MAX_PARTICIPANTS,
  });

  const token = await at.toJwt();

  return NextResponse.json({ token, serverUrl: config.serverUrl }, { headers: NO_STORE });
}

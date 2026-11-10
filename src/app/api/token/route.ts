import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  AccessToken,
  RoomConfiguration,
  RoomAgentDispatch,
} from "livekit-server-sdk";
import { MAX_PARTICIPANTS } from "@/lib/config";
import { parseTokenRequest } from "@/lib/tokenRequest";

// 範例的 token API，依 CLAUDE.md「LiveKit 約定」調整（階段 2）：
// - 房間名稱＝會議代碼；name＝會前預覽輸入的名字；identity＝伺服器產生的隨機 UUID。
// - 改用 POST＋JSON：名字不出現在網址裡，也就不會留在伺服器的存取紀錄。
// - 派送翻譯 Agent、每場上限、有效時間與權限沿用範例。

const SESSION_TTL_SECONDS = 4 * 60 * 60; // 4h hard cap per grill Q21
const EMPTY_ROOM_TIMEOUT = 60; // close empty rooms after 60s
const DEPARTURE_TIMEOUT = 30; // close after last person leaves
// Must match agent_name in translator/src/agent.py. Using "gemini-translator"
// instead of the generic "translator" to avoid colliding with stale Cloud
// Agents that may already be registered under "translator".
const TRANSLATOR_AGENT_NAME = "gemini-translator";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON" }, { status: 400 });
  }

  const parsed = parseTokenRequest(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { room, name } = parsed.value;

  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const serverUrl = process.env.LIVEKIT_URL;

  if (!apiKey || !apiSecret || !serverUrl) {
    return NextResponse.json(
      { error: "LiveKit credentials not configured" },
      { status: 500 },
    );
  }

  const at = new AccessToken(apiKey, apiSecret, {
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

  return NextResponse.json(
    { token, serverUrl },
    { headers: { "Cache-Control": "no-store" } },
  );
}

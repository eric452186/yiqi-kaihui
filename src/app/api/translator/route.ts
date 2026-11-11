import { NextRequest, NextResponse } from "next/server";
import { TokenVerifier, type ClaimGrants } from "livekit-server-sdk";
import { TRANSLATOR_AGENT_NAME } from "@/lib/config";
import { PARTICIPANT_KIND_AGENT } from "@/lib/roomCapacity";
import { MAX_REQUEST_BYTES, parseJsonBody } from "@/lib/tokenRequest";
import { bearerToken, dispatchCreatedAtMs, parseTranslatorRequest } from "@/lib/translatorRequest";
import {
  NO_STORE,
  TOO_LARGE,
  dispatchService,
  liveKitServerConfig,
  readBodyText,
  roomService,
} from "../_lib/livekit";

/**
 * POST /api/translator：翻譯 Agent 意外離開會議時，會議中的網頁請伺服器把它派回來（階段 5，
 * CLAUDE.md「語言規則」補充規則）。token 裡的派送只在房間建立時生效，所以要另外派送。
 *
 * 只給會議中的人用：要帶自己的 LiveKit token（Authorization: Bearer），伺服器驗簽章、
 * token 的房間＝這場會議、本人現在在房間裡。Agent 已經在、或 30 秒內派過就不再派
 * （多人同時請求也只派一次；萬一還是派了兩個，Agent 端 identity 較大的那個會自己離開）。
 */

const REDISPATCH_COOLDOWN_MS = 30_000;

function reply(status: number, body: Record<string, string>) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const raw = await readBodyText(req, MAX_REQUEST_BYTES);
  if (raw === TOO_LARGE) return reply(413, { error: "Request body is too large" });
  const body = parseJsonBody(raw, req.headers.get("content-length"));
  if (!body.ok) return reply(body.status, { error: body.error });
  const parsed = parseTranslatorRequest(body.value);
  if (!parsed.ok) return reply(400, { error: parsed.error });
  const { room } = parsed;

  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return reply(401, { error: "Missing token" });

  const config = liveKitServerConfig();
  if (!config) return reply(500, { error: "LiveKit credentials not configured" });

  let claims: ClaimGrants;
  try {
    claims = await new TokenVerifier(config.apiKey, config.apiSecret).verify(token);
  } catch {
    return reply(401, { error: "Invalid token" });
  }
  const identity = claims.sub;
  if (!identity || claims.video?.room !== room || !claims.video?.roomJoin) {
    return reply(403, { error: "Token is not for this meeting" });
  }

  let participants;
  try {
    participants = await roomService(config).listParticipants(room);
  } catch {
    return reply(404, { error: "Meeting not found" });
  }
  if (!participants.some((participant) => participant.identity === identity)) {
    return reply(403, { error: "Not in this meeting" });
  }
  if (participants.some((participant) => participant.kind === PARTICIPANT_KIND_AGENT)) {
    return reply(200, { status: "present" });
  }

  const dispatcher = dispatchService(config);
  const now = Date.now();
  try {
    const dispatches = await dispatcher.listDispatch(room);
    const recent = dispatches.some((dispatch) => {
      if (dispatch.agentName !== TRANSLATOR_AGENT_NAME) return false;
      const createdAt = dispatchCreatedAtMs(dispatch.state?.createdAt);
      return createdAt !== null && now - createdAt < REDISPATCH_COOLDOWN_MS;
    });
    if (recent) return reply(202, { status: "pending" });
    await dispatcher.createDispatch(room, TRANSLATOR_AGENT_NAME, {
      metadata: JSON.stringify({ sessionId: room }),
    });
  } catch {
    return reply(502, { error: "Could not dispatch the translator" });
  }
  return reply(202, { status: "dispatched" });
}

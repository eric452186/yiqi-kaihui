import { MAX_PARTICIPANTS } from "./config";

/**
 * 每場最多 8 人（CLAUDE.md「語言規則」補充規則）：LiveKit 的房間上限實測沒有作用，
 * 所以 token API 發 token 前先查房間裡的人數（翻譯 Agent 不算）。
 */

/** LiveKit ParticipantInfo.Kind.AGENT（@livekit/protocol；livekit-server-sdk 沒有匯出這個列舉）。 */
export const PARTICIPANT_KIND_AGENT = 4;

/** 房間裡的人（不算翻譯 Agent）。 */
export function countPeople(participants: readonly { kind?: number }[]): number {
  return participants.filter((participant) => participant.kind !== PARTICIPANT_KIND_AGENT).length;
}

export function isRoomFull(
  participants: readonly { kind?: number }[],
  max: number = MAX_PARTICIPANTS,
): boolean {
  return countPeople(participants) >= max;
}

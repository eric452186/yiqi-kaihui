import { describe, expect, it } from "vitest";
import { MAX_PARTICIPANTS } from "./config";
import { PARTICIPANT_KIND_AGENT, countPeople, isRoomFull } from "./roomCapacity";

const person = { kind: 0 };
const agent = { kind: PARTICIPANT_KIND_AGENT };

describe("每場最多 8 人（翻譯 Agent 不算）", () => {
  it("只算人，不算翻譯 Agent", () => {
    expect(countPeople([person, agent, person])).toBe(2);
    expect(countPeople([])).toBe(0);
    expect(countPeople([{}])).toBe(1); // 沒有 kind 的當成人
  });

  it(`${MAX_PARTICIPANTS} 個人就滿了，Agent 不佔名額`, () => {
    const seven = Array.from({ length: MAX_PARTICIPANTS - 1 }, () => person);
    expect(isRoomFull([...seven, agent])).toBe(false);
    expect(isRoomFull([...seven, person])).toBe(true);
    expect(isRoomFull([person, person], 2)).toBe(true);
  });
});

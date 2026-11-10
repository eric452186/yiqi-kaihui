import { describe, expect, it } from "vitest";
import { formatTime, formatTimeAndDate } from "./time";

describe("formatTime", () => {
  it.each([
    [new Date(2026, 10, 10, 16, 1), "下午4:01"],
    [new Date(2026, 10, 10, 9, 5), "上午9:05"],
    [new Date(2026, 10, 10, 0, 30), "上午12:30"],
    [new Date(2026, 10, 10, 12, 0), "下午12:00"],
  ])("%s → %s", (date, expected) => {
    expect(formatTime(date)).toBe(expected);
  });
});

describe("formatTimeAndDate", () => {
  it("時間 • 月日 星期", () => {
    expect(formatTimeAndDate(new Date(2026, 10, 10, 16, 1))).toBe("下午4:01 • 11月10日 週二");
  });
});

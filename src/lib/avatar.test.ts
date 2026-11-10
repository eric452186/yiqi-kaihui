import { describe, expect, it } from "vitest";
import { AVATAR_COLORS, avatarColor, avatarInitial } from "./avatar";

describe("avatarColor", () => {
  it("同一個名字永遠同一個顏色", () => {
    expect(avatarColor("陳怡君")).toBe(avatarColor("陳怡君"));
    expect(avatarColor("Emily Carter")).toBe(avatarColor("Emily Carter"));
  });

  it("顏色來自固定色盤", () => {
    for (const name of ["", "A", "陳怡君", "Emily Carter", "佐藤健太", "👍"]) {
      expect(AVATAR_COLORS).toContain(avatarColor(name));
    }
  });

  it("不同名字會分到不同顏色", () => {
    const colors = new Set(["Alice", "Bob", "Carol", "Dave", "Eve", "陳怡君", "佐藤健太"].map(avatarColor));
    expect(colors.size).toBeGreaterThan(1);
  });
});

describe("avatarInitial", () => {
  it.each([
    ["陳怡君", "陳"],
    ["emily carter", "E"],
    ["  bob", "B"],
    ["佐藤健太", "佐"],
    ["👍🏽 Thumbs", "👍🏽"],
    ["", "?"],
    ["   ", "?"],
  ])("%j → %s", (name, initial) => {
    expect(avatarInitial(name)).toBe(initial);
  });
});

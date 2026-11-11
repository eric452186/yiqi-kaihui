import { describe, expect, it } from "vitest";
import {
  TokenRequestError,
  classifyJoinError,
  classifyMediaError,
  groupMediaProblems,
} from "./mediaErrors";

const domError = (name: string) => Object.assign(new Error(name), { name });

describe("classifyMediaError", () => {
  it("拒絕權限（含關掉詢問視窗）→ denied", () => {
    expect(classifyMediaError(domError("NotAllowedError"))).toBe("denied");
    expect(classifyMediaError(domError("PermissionDeniedError"))).toBe("denied");
  });

  it("沒有裝置或指定的裝置不見了 → notFound", () => {
    expect(classifyMediaError(domError("NotFoundError"))).toBe("notFound");
    expect(classifyMediaError(domError("OverconstrainedError"))).toBe("notFound");
  });

  it("裝置被其他程式占用 → inUse", () => {
    expect(classifyMediaError(domError("NotReadableError"))).toBe("inUse");
  });

  it("其他錯誤 → other", () => {
    expect(classifyMediaError(domError("AbortError"))).toBe("other");
    expect(classifyMediaError("oops")).toBe("other");
    expect(classifyMediaError(null)).toBe("other");
  });
});

describe("groupMediaProblems", () => {
  it("沒有問題：不顯示說明", () => {
    expect(groupMediaProblems({ audio: null, video: null })).toEqual([]);
  });

  it("鏡頭和麥克風都沒權限：合併成一段，鏡頭在前", () => {
    expect(groupMediaProblems({ audio: "denied", video: "denied" })).toEqual([
      { problem: "denied", kinds: ["video", "audio"] },
    ]);
  });

  it("不同問題分開說明", () => {
    expect(groupMediaProblems({ audio: "inUse", video: "notFound" })).toEqual([
      { problem: "notFound", kinds: ["video"] },
      { problem: "inUse", kinds: ["audio"] },
    ]);
  });

  it("只有麥克風有問題", () => {
    expect(groupMediaProblems({ audio: "denied", video: null })).toEqual([
      { problem: "denied", kinds: ["audio"] },
    ]);
  });
});

describe("classifyJoinError", () => {
  const connectionError = (reasonName: string, message = "") => ({
    name: "ConnectionError",
    reasonName,
    message,
  });

  it("會議人數已滿 → roomFull", () => {
    expect(classifyJoinError(connectionError("NotAllowed", "room is full"))).toBe("roomFull");
    expect(classifyJoinError(connectionError("NotAllowed", "max participants limit exceeded"))).toBe(
      "roomFull",
    );
  });

  it("連不到伺服器 → network", () => {
    for (const reason of ["ServerUnreachable", "Timeout", "WebSocket"]) {
      expect(classifyJoinError(connectionError(reason)), reason).toBe("network");
    }
    expect(classifyJoinError(new TypeError("Failed to fetch"))).toBe("network");
    expect(classifyJoinError(new TokenRequestError(0))).toBe("network");
  });

  it("其他（例如 token API 回 500、權限不足）→ unavailable", () => {
    expect(classifyJoinError(new TokenRequestError(500))).toBe("unavailable");
    expect(classifyJoinError(connectionError("NotAllowed", "permission denied"))).toBe(
      "unavailable",
    );
    expect(classifyJoinError(new Error("???"))).toBe("unavailable");
    expect(classifyJoinError(undefined)).toBe("unavailable");
  });
});

describe("classifyJoinError（階段 5：token API 查到房間已滿）", () => {
  it("409 → 這場會議已滿", () => {
    expect(classifyJoinError(new TokenRequestError(409))).toBe("roomFull");
    expect(classifyJoinError(new TokenRequestError(500))).toBe("unavailable");
    expect(classifyJoinError(new TokenRequestError(0))).toBe("network");
  });
});

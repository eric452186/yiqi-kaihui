import { describe, expect, it } from "vitest";
import { computeGridLayout } from "./gridLayout";

describe("computeGridLayout", () => {
  it("沒有人或沒有空間時回傳 0", () => {
    expect(computeGridLayout(0, 1000, 600)).toEqual({ columns: 0, rows: 0, tileWidth: 0, tileHeight: 0 });
    expect(computeGridLayout(3, 0, 600).tileWidth).toBe(0);
    expect(computeGridLayout(3, 1000, 0).tileWidth).toBe(0);
  });

  it("1 個人時填滿整個區域", () => {
    expect(computeGridLayout(1, 1248.6, 688.2)).toEqual({ columns: 1, rows: 1, tileWidth: 1248, tileHeight: 688 });
  });

  it("3 個人、1280×800 視窗：上 2 下 1", () => {
    // 舞台 1248×688（扣掉 padding 與底部列）
    const layout = computeGridLayout(3, 1248, 688);
    expect(layout.columns).toBe(2);
    expect(layout.rows).toBe(2);
    expect(layout.tileWidth).toBe(604);
    expect(layout.tileHeight).toBe(339);
  });

  it("又寬又矮的區域排成一列", () => {
    const layout = computeGridLayout(3, 2000, 300);
    expect(layout.columns).toBe(3);
    expect(layout.rows).toBe(1);
  });

  it("又窄又高的區域排成一欄", () => {
    const layout = computeGridLayout(3, 400, 1200);
    expect(layout.columns).toBe(1);
    expect(layout.rows).toBe(3);
  });

  it("格子不會超出區域", () => {
    for (const count of [2, 3, 4, 5, 6, 7, 8]) {
      for (const [w, h] of [
        [1248, 688],
        [872, 498],
        [1888, 968],
        [343, 500],
      ]) {
        const { columns, rows, tileWidth, tileHeight } = computeGridLayout(count, w, h);
        expect(columns * rows).toBeGreaterThanOrEqual(count);
        expect(columns * tileWidth + (columns - 1) * 8).toBeLessThanOrEqual(w);
        expect(rows * tileHeight + (rows - 1) * 8).toBeLessThanOrEqual(h);
      }
    }
  });
});

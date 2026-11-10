/**
 * 視訊格子排列：在可用空間內找出讓每格（16:9）最大的欄數。
 * 只有 1 格時直接填滿整個區域（1 位遠端參與者時的大畫面）。
 */

export interface GridLayout {
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
}

const EMPTY: GridLayout = { columns: 0, rows: 0, tileWidth: 0, tileHeight: 0 };

export function computeGridLayout(
  count: number,
  width: number,
  height: number,
  gap = 8,
  aspectRatio = 16 / 9,
): GridLayout {
  if (count <= 0 || width <= 0 || height <= 0) return EMPTY;
  if (count === 1) {
    return { columns: 1, rows: 1, tileWidth: Math.floor(width), tileHeight: Math.floor(height) };
  }

  let best = EMPTY;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const maxWidth = (width - gap * (columns - 1)) / columns;
    const maxHeight = (height - gap * (rows - 1)) / rows;
    if (maxWidth <= 0 || maxHeight <= 0) continue;
    const tileWidth = Math.floor(Math.min(maxWidth, maxHeight * aspectRatio));
    if (tileWidth > best.tileWidth) {
      best = { columns, rows, tileWidth, tileHeight: Math.floor(tileWidth / aspectRatio) };
    }
  }
  return best;
}

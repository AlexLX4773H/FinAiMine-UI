// The squarified treemap of Bruls, Huizing and van Wijk: rows are laid along the shorter side of what is left,
// and a row takes another item only while its worst aspect ratio gets no worse. Pure: no DOM, no React.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Tile extends Rect {
  id: string;
}

export interface TreemapItem {
  id: string;
  value: number;
}

/** Worst aspect ratio in a row of areas (sorted largest first) laid along a side of length `side`. */
function worstRatio(areas: readonly number[], from: number, to: number, rowSum: number, side: number): number {
  const largest = areas[from];
  const smallest = areas[to - 1];
  const sideSq = side * side;
  const sumSq = rowSum * rowSum;
  return Math.max((sideSq * largest) / sumSq, sumSq / (sideSq * smallest));
}

function byValueThenId(a: TreemapItem, b: TreemapItem): number {
  if (a.value !== b.value) return b.value - a.value;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/**
 * Lays `items` out in `rect`, each tile's area in proportion to its value. Zero, negative and non-finite values are
 * left out. Tiles come back biggest first, ties by id, whatever order the items were given in.
 */
export function squarify(items: readonly TreemapItem[], rect: Rect): Tile[] {
  const usable = items.filter((item) => Number.isFinite(item.value) && item.value > 0).sort(byValueThenId);
  const usableRect = [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0;
  if (usable.length === 0 || !usableRect) return [];

  const total = usable.reduce((sum, item) => sum + item.value, 0);
  const scale = (rect.w * rect.h) / total;
  const areas = usable.map((item) => item.value * scale);
  const tiles: Tile[] = [];

  let { x, y, w, h } = rect;
  let start = 0;
  while (start < usable.length) {
    const side = Math.min(w, h);
    let end = start + 1;
    let rowSum = areas[start];
    let worst = worstRatio(areas, start, end, rowSum, side);
    while (end < usable.length) {
      const nextSum = rowSum + areas[end];
      const nextWorst = worstRatio(areas, start, end + 1, nextSum, side);
      if (nextWorst > worst) break;
      rowSum = nextSum;
      worst = nextWorst;
      end += 1;
    }

    const lastRow = end === usable.length;
    if (w >= h) {
      // A column down the left edge, each tile as tall as its share of the column.
      const thickness = lastRow ? w : rowSum / h;
      let top = y;
      for (let i = start; i < end; i += 1) {
        const height = i === end - 1 ? y + h - top : areas[i] / thickness;
        tiles.push({ id: usable[i].id, x, y: top, w: thickness, h: height });
        top += height;
      }
      x += thickness;
      w -= thickness;
    } else {
      // A band along the top edge, each tile as wide as its share of the band.
      const thickness = lastRow ? h : rowSum / w;
      let left = x;
      for (let i = start; i < end; i += 1) {
        const width = i === end - 1 ? x + w - left : areas[i] / thickness;
        tiles.push({ id: usable[i].id, x: left, y, w: width, h: thickness });
        left += width;
      }
      y += thickness;
      h -= thickness;
    }
    start = end;
  }
  return tiles;
}

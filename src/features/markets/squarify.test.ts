import { describe, expect, it } from 'vitest';
import { squarify, type Tile } from './squarify';

const RECT = { x: 10, y: 20, w: 600, h: 400 };

const area = (t: Tile) => t.w * t.h;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** A small seeded generator, so a failing case can be replayed. */
function lcg(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('squarify', () => {
  it('squarify preserves total area', () => {
    const tiles = squarify(
      [
        { id: 'a', value: 6 },
        { id: 'b', value: 6 },
        { id: 'c', value: 4 },
        { id: 'd', value: 3 },
        { id: 'e', value: 2 },
        { id: 'f', value: 2 },
        { id: 'g', value: 1 },
      ],
      RECT,
    );
    expect(tiles).toHaveLength(7);
    expect(Math.abs(sum(tiles.map(area)) - RECT.w * RECT.h)).toBeLessThan(1e-6);
  });

  it('squarify keeps every tile inside rect', () => {
    const tiles = squarify(
      Array.from({ length: 50 }, (_, i) => ({ id: `s${i}`, value: 1 + ((i * 37) % 23) })),
      RECT,
    );
    const eps = 1e-9;
    for (const t of tiles) {
      expect(t.x).toBeGreaterThanOrEqual(RECT.x - eps);
      expect(t.y).toBeGreaterThanOrEqual(RECT.y - eps);
      expect(t.x + t.w).toBeLessThanOrEqual(RECT.x + RECT.w + eps);
      expect(t.y + t.h).toBeLessThanOrEqual(RECT.y + RECT.h + eps);
    }
  });

  it('squarify single item fills rect', () => {
    expect(squarify([{ id: 'only', value: 42 }], RECT)).toEqual([{ id: 'only', ...RECT }]);
  });

  it('squarify ignores zero values', () => {
    const tiles = squarify(
      [
        { id: 'a', value: 5 },
        { id: 'zero', value: 0 },
        { id: 'b', value: 5 },
      ],
      RECT,
    );
    expect(tiles.map((t) => t.id).sort()).toEqual(['a', 'b']);
    expect(Math.abs(sum(tiles.map(area)) - RECT.w * RECT.h)).toBeLessThan(1e-6);
  });

  it('ignores negative and non-finite values too', () => {
    const tiles = squarify(
      [
        { id: 'neg', value: -3 },
        { id: 'nan', value: Number.NaN },
        { id: 'inf', value: Number.POSITIVE_INFINITY },
        { id: 'ok', value: 2 },
      ],
      RECT,
    );
    expect(tiles).toEqual([{ id: 'ok', ...RECT }]);
  });

  it('returns nothing for no usable items or an empty rect', () => {
    expect(squarify([], RECT)).toEqual([]);
    expect(squarify([{ id: 'a', value: 0 }], RECT)).toEqual([]);
    expect(squarify([{ id: 'a', value: 1 }], { x: 0, y: 0, w: 0, h: 100 })).toEqual([]);
    expect(squarify([{ id: 'a', value: 1 }], { x: 0, y: 0, w: 100, h: -5 })).toEqual([]);
  });

  it('orders by value descending with ties by id, whatever order it is given', () => {
    const items = [
      { id: 'c', value: 2 },
      { id: 'b', value: 5 },
      { id: 'a', value: 2 },
      { id: 'd', value: 9 },
    ];
    const forward = squarify(items, RECT);
    const backward = squarify([...items].reverse(), RECT);
    expect(forward.map((t) => t.id)).toEqual(['d', 'b', 'a', 'c']);
    expect(backward).toEqual(forward);
  });

  it('sizes each tile in proportion to its value', () => {
    const tiles = squarify(
      [
        { id: 'big', value: 75 },
        { id: 'small', value: 25 },
      ],
      { x: 0, y: 0, w: 100, h: 100 },
    );
    expect(area(tiles[0])).toBeCloseTo(7500, 6);
    expect(area(tiles[1])).toBeCloseTo(2500, 6);
  });

  it('keeps tiles reasonably square: a row grows only while its worst aspect ratio improves', () => {
    // Four equal items in a square: a 2x2 grid is the best layout, not a strip of four.
    const tiles = squarify(
      ['a', 'b', 'c', 'd'].map((id) => ({ id, value: 1 })),
      { x: 0, y: 0, w: 100, h: 100 },
    );
    for (const t of tiles) {
      expect(t.w).toBeCloseTo(50, 6);
      expect(t.h).toBeCloseTo(50, 6);
    }
  });

  describe('for random inputs', () => {
    it('preserves each tile area, stays inside the rect and never overlaps', () => {
      const rand = lcg(20261211);
      for (let round = 0; round < 200; round += 1) {
        const n = 1 + Math.floor(rand() * 60);
        const items = Array.from({ length: n }, (_, i) => ({ id: `i${i}`, value: 0.01 + rand() * 1000 }));
        const rect = { x: rand() * 50, y: rand() * 50, w: 20 + rand() * 900, h: 20 + rand() * 900 };
        const tiles = squarify(items, rect);
        const total = sum(items.map((i) => i.value));
        const scale = (rect.w * rect.h) / total;

        expect(tiles).toHaveLength(n);
        const byId = new Map(items.map((i) => [i.id, i.value]));
        for (const t of tiles) {
          expect(Math.abs(area(t) - (byId.get(t.id) as number) * scale)).toBeLessThan(1e-6);
          expect(t.x).toBeGreaterThanOrEqual(rect.x - 1e-9);
          expect(t.y).toBeGreaterThanOrEqual(rect.y - 1e-9);
          expect(t.x + t.w).toBeLessThanOrEqual(rect.x + rect.w + 1e-9);
          expect(t.y + t.h).toBeLessThanOrEqual(rect.y + rect.h + 1e-9);
        }
        for (let a = 0; a < tiles.length; a += 1) {
          for (let b = a + 1; b < tiles.length; b += 1) {
            const dx = Math.min(tiles[a].x + tiles[a].w, tiles[b].x + tiles[b].w) - Math.max(tiles[a].x, tiles[b].x);
            const dy = Math.min(tiles[a].y + tiles[a].h, tiles[b].y + tiles[b].h) - Math.max(tiles[a].y, tiles[b].y);
            expect(dx <= 1e-6 || dy <= 1e-6).toBe(true);
          }
        }
        expect(Math.abs(sum(tiles.map(area)) - rect.w * rect.h)).toBeLessThan(1e-6);
      }
    });
  });
});

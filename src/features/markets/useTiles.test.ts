import { describe, expect, it } from 'vitest';
import { defaultFor } from '../../lib/prefs/schema';
import { withTile } from './useTiles';

const base = defaultFor('prefs');

describe('withTile', () => {
  it('sets the state asked for, so the same choice made in two tabs is kept when it is applied again', () => {
    const once = withTile(base, 'markets.map', false);
    expect(once.tilesClosed).toEqual(['markets.map']);
    expect(withTile(once, 'markets.map', false).tilesClosed).toEqual(['markets.map']);
    expect(withTile(withTile(once, 'markets.map', true), 'markets.map', true).tilesClosed).toEqual([]);
  });

  it('keeps the other tiles, ids it does not know, and every other preference', () => {
    const prefs = { ...base, sectionsClosed: ['news'], tilesClosed: ['future.tile', 'portfolio.map'] };
    expect(withTile(prefs, 'markets.map', false)).toEqual({ ...prefs, tilesClosed: ['future.tile', 'portfolio.map', 'markets.map'] });
    expect(withTile(prefs, 'portfolio.map', true)).toEqual({ ...prefs, tilesClosed: ['future.tile'] });
  });

  it('reads prefs saved before tiles could be minimised as all open', () => {
    const old = { ...base, tilesClosed: undefined };
    expect(withTile(old, 'portfolio.value', false).tilesClosed).toEqual(['portfolio.value']);
  });
});

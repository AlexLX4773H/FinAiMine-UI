// How often the workspace draws for one move of the crosshair: the engine reports the point and then the indicator
// values in the same call, and the two are one commit, not two. (The drawing bar used to add a second, nested one: it is
// memoised now and does not draw for a move that is not its own.)
import { Profiler, type ProfilerOnRenderCallback } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { makeFake, sessions, type Fake } from '../../test/chartFakes';
import { Harness } from '../../test/harness';
import { seededPrefs } from '../../test/seededPrefs';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine, CrosshairPoint } from './engine';

const HISTORY = sessions('2025-06-02', 120);
let fakes: Fake[];
const factory = vi.fn((_element: HTMLElement): ChartEngine => {
  const fake = makeFake();
  fakes.push(fake);
  return fake.engine;
});

beforeEach(() => {
  fakes = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

const point = (date: string): CrosshairPoint => ({ date, values: { open: 1, high: 2, low: 0.5, close: 1.5, volume: 10, delivery_pct: 50 } });

describe('a move of the crosshair', () => {
  it('is one commit, for the point and the indicator values together', async () => {
    const commits: string[] = [];
    const onRender: ProfilerOnRenderCallback = (_id, phase) => commits.push(phase);
    const prefs = seededPrefs();
    render(
      <Harness controller={prefs.controller}>
        <Profiler id="chart" onRender={onRender}>
          <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} />
        </Profiler>
      </Harness>,
    );
    expect(screen.getByRole('group', { name: 'RELIANCE price chart' })).toBeInTheDocument();
    const fake = fakes[0];
    await act(async () => undefined);
    commits.length = 0;
    // As the library calls it: outside any React event, so React batches by itself.
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    try {
      fake.crosshair.forEach((cb) => cb(point(HISTORY[50].date)));
      fake.readouts.forEach((cb) => cb({}));

      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    }
    expect(commits).toHaveLength(1);
  });
});

import * as Tooltip from '@radix-ui/react-tooltip';
import { fireEvent, render, screen } from '@testing-library/react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrawingBar } from './DrawingBar';


function mount() {
  return render(
    <Tooltip.Provider>
      <DrawingBar
        tool={null}
        onTool={vi.fn()}
        magnet={false}
        onMagnet={vi.fn()}
        locked={false}
        onLocked={vi.fn()}
        hidden={false}
        onHidden={vi.fn()}
        count={0}
        onRemoveAll={vi.fn()}
      />
    </Tooltip.Provider>,
  );
}

const bar = () => screen.getByRole('toolbar', { name: 'Drawing tools' });

/** jsdom lays nothing out: the bar is given the sizes a short chart would give it. */
function size(client: number, content: number) {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(client);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(content);
}

describe('the drawing bar when the chart is too short for all of it', () => {
  beforeEach(() => vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says there is more below, then above and below, then above, as it is scrolled', () => {
    size(200, 480);
    mount();
    expect(bar()).toHaveAttribute('data-overflow', 'below');
    bar().scrollTop = 100;
    fireEvent.scroll(bar());
    expect(bar()).toHaveAttribute('data-overflow', 'both');
    bar().scrollTop = 280;
    fireEvent.scroll(bar());
    expect(bar()).toHaveAttribute('data-overflow', 'above');
  });

  it('says nothing when everything fits', () => {
    size(480, 480);
    mount();
    expect(bar()).not.toHaveAttribute('data-overflow');
  });
});

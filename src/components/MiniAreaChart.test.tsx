import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { level, sessionDate } from '../lib/format';
import { MiniAreaChart, type AreaPoint } from './MiniAreaChart';

const points: AreaPoint[] = [
  { date: '2026-12-03', value: 100 },
  { date: '2026-12-04', value: 110 },
  { date: '2026-12-07', value: 105 },
  { date: '2026-12-08', value: 115 },
  { date: '2026-12-09', value: 121 },
];

function chart(pts: AreaPoint[] = points) {
  return render(<MiniAreaChart points={pts} label="Nifty 50 close" formatValue={level} formatDate={sessionDate} />);
}

const segments = (d: string | null) => (d ?? '').split('M').filter(Boolean).length;

afterEach(() => vi.restoreAllMocks());

describe('MiniAreaChart', () => {
  it('names itself with the first and last value and the change', () => {
    chart();
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Nifty 50 close, Thu 3 Dec 2026 to Wed 9 Dec 2026: 100.00 to 121.00, up 21.00%',
    );
  });

  it('says down, in words, when the series fell', () => {
    chart([
      { date: '2026-12-03', value: 200 },
      { date: '2026-12-04', value: 150 },
    ]);
    expect(screen.getByRole('img')).toHaveAccessibleName(/: 200\.00 to 150\.00, down 25\.00%$/);
  });

  it('draws the index as one gold line and a soft area, with no gradient or glow', () => {
    const { container } = chart();
    const line = container.querySelector('path[data-part="line"]');
    const area = container.querySelector('path[data-part="area"]');
    expect(line).toBeInTheDocument();
    expect(area).toBeInTheDocument();
    expect(line).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    expect(container.querySelector('linearGradient, radialGradient, filter, feGaussianBlur')).toBeNull();
  });

  it('breaks the line where a value is missing', () => {
    const { container } = chart([
      { date: '2026-12-03', value: 100 },
      { date: '2026-12-04', value: 110 },
      { date: '2026-12-07', value: null },
      { date: '2026-12-08', value: 115 },
      { date: '2026-12-09', value: 121 },
    ]);
    expect(segments(container.querySelector('path[data-part="line"]')?.getAttribute('d') ?? null)).toBe(2);
    expect(segments(container.querySelector('path[data-part="area"]')?.getAttribute('d') ?? null)).toBe(2);
  });

  it('draws nothing but says so when there is no usable value', () => {
    const { container } = chart([
      { date: '2026-12-03', value: null },
      { date: '2026-12-04', value: null },
    ]);
    expect(container.querySelector('path')).toBeNull();
    expect(screen.getByRole('img')).toHaveAccessibleName('Nifty 50 close: no data');
  });

  it('shows the date and value of the session under the pointer', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0, toJSON: () => ({}),
    });
    const { container } = chart();
    const plot = container.querySelector('[data-part="plot"]') as HTMLElement;
    fireEvent.pointerMove(plot, { clientX: 50, clientY: 20, pointerType: 'mouse' });
    expect(screen.getByText('Mon 7 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('105.00')).toBeInTheDocument();
    fireEvent.pointerLeave(plot, { pointerType: 'mouse' });
    expect(screen.queryByText('Mon 7 Dec 2026')).not.toBeInTheDocument();
  });

  it('labels the first and last session under the plot', () => {
    chart();
    expect(screen.getByText('3 Dec')).toBeInTheDocument();
    expect(screen.getByText('9 Dec')).toBeInTheDocument();
  });

  it('draws a second series as its own line, breaks it at a gap, and reads out where it went', () => {
    const { container } = render(
      <MiniAreaChart
        points={points}
        label="Your holdings"
        formatValue={level}
        formatDate={sessionDate}
        reference={{ label: 'Nifty 50, same start', values: [100, 102, null, 104, 103] }}
      />,
    );
    expect(segments((container.querySelector('path[data-part="reference"]') as Element).getAttribute('d'))).toBe(2);
    expect(screen.getByRole('img')).toHaveAccessibleName(/up 21\.00%\. Nifty 50, same start: 100\.00 to 103\.00$/);
  });
});

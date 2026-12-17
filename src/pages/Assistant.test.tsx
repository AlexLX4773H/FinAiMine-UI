import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/harness';
import Assistant from './Assistant';

describe('Assistant', () => {
  it('assistant page says what is coming and has no input', async () => {
    const { container } = await renderApp(<Assistant />, { path: '/assistant' });

    expect(screen.getByRole('heading', { level: 1, name: 'Assistant' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('Coming in a later release')).toBeInTheDocument();

    const groups: Array<[string, string]> = [
      ['Stocks', 'How did RELIANCE do against the Nifty this year?'],
      ['Funds', "Compare my funds' 3-year returns."],
      ['Learning to invest', 'What does delivery % tell me?'],
      ['What to watch out for', 'What are the risks of buying after a big delivery spike?'],
    ];
    for (const [label, prompt] of groups) {
      const heading = screen.getByRole('heading', { level: 2, name: label });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      expect(within(section as HTMLElement).getByText(prompt)).toBeInTheDocument();
    }
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(groups.length);

    expect(container.querySelector('textarea, input')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});

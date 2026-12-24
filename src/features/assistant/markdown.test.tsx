import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from './Markdown';

const TABLE = ['| Window | RELIANCE |', '| --- | ---: |', '| 1 month | +2.10% |', '| 1 year | +11.20% |'].join('\n');

describe('Markdown', () => {
  it('renders a GFM table', () => {
    render(<Markdown text={TABLE} />);

    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Window', 'RELIANCE']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByRole('cell', { name: '+11.20%' })).toBeInTheDocument();
  });

  it('renders text, lists, emphasis and a fenced block', () => {
    const { container } = render(
      <Markdown text={'A **strong** word and `code`.\n\n- one\n- two\n\n```\nplain block\n```'} />,
    );

    expect(container.querySelector('strong')).toHaveTextContent('strong');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(container.querySelector('pre')).toHaveTextContent('plain block');
  });

  it('drops raw HTML', () => {
    const { container } = render(
      <Markdown
        text={'Before <script>window.hacked = true</script><img src="x" onerror="alert(1)"> <b>bold</b> after\n\n<div>block</div>'}
      />,
    );

    expect(container.querySelector('script, img, b')).toBeNull();
    // The tags go; the words between them stay as plain text, which cannot run.
    expect(container.textContent).toContain('hacked');
    expect(container.textContent).not.toContain('<');
    expect(container.textContent).not.toContain('block');
    expect(container.textContent).toContain('Before');
    expect(container.textContent).toContain('after');
  });

  it('opens http, https and wiki entry links safely', () => {
    render(
      <Markdown
        text={[
          '[secure](https://example.com/a)',
          '[plain](http://example.org/b)',
          '[wiki entry](/wiki?entry=table%3Abronze_prices)',
          '[script](javascript:alert(1))',
          '[data](data:text/html;base64,PHNjcmlwdD4=)',
          '[mail](mailto:someone@example.com)',
          '[relative](/stocks/RELIANCE)',
          '[other wiki query](/wiki?next=https%3A%2F%2Fevil.example)',
          '[extra wiki parameter](/wiki?entry=table%3Abronze_prices&next=https%3A%2F%2Fevil.example)',
          '[protocol relative](//evil.example/x)',
          '![tracker](https://tracker.example/p.png)',
        ].join('\n\n')}
      />,
    );

    for (const name of ['secure', 'plain', 'wiki entry']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(screen.getByRole('link', { name: 'secure' })).toHaveAttribute('href', 'https://example.com/a');
    expect(screen.getByRole('link', { name: 'wiki entry' })).toHaveAttribute('href', '/wiki?entry=table%3Abronze_prices');
    expect(screen.getAllByRole('link')).toHaveLength(3);
    for (const text of ['script', 'data', 'mail', 'relative', 'other wiki query', 'extra wiki parameter', 'protocol relative']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('renders wiki entry links as plain text when wikiOrigin is null while keeping HTTP(S) links', () => {
    render(
      <Markdown
        wikiOrigin={null}
        text={[
          '[wiki entry](/wiki?entry=table%3Abronze_prices)',
          '[secure](https://example.com/a)',
          '[plain](http://example.org/b)',
        ].join('\n\n')}
      />,
    );

    expect(screen.queryByRole('link', { name: 'wiki entry' })).not.toBeInTheDocument();
    expect(screen.getByText('wiki entry')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'secure' })).toHaveAttribute('href', 'https://example.com/a');
    expect(screen.getByRole('link', { name: 'plain' })).toHaveAttribute('href', 'http://example.org/b');
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('prefixes strict wiki entry links with a configured wikiOrigin while still dropping unsafe wiki URLs', () => {
    render(
      <Markdown
        wikiOrigin="https://data.example.com"
        text={[
          '[wiki entry](/wiki?entry=table%3Abronze_prices)',
          '[other wiki query](/wiki?next=https%3A%2F%2Fevil.example)',
          '[extra wiki parameter](/wiki?entry=table%3Abronze_prices&next=https%3A%2F%2Fevil.example)',
          '[protocol relative](//evil.example/wiki?entry=a)',
        ].join('\n\n')}
      />,
    );

    const wiki = screen.getByRole('link', { name: 'wiki entry' });
    expect(wiki).toHaveAttribute('href', 'https://data.example.com/wiki?entry=table%3Abronze_prices');
    expect(wiki).toHaveAttribute('target', '_blank');
    expect(wiki).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('wide tables scroll inside the turn', () => {
    render(<Markdown text={TABLE} />);

    const table = screen.getByRole('table');
    const wrapper = table.parentElement as HTMLElement;
    expect(wrapper.className).toMatch(/scroll/);
    expect(getComputedStyle(wrapper).overflowX).toBe('auto');
    // Only the wrapper scrolls: the text itself never makes the page wider.
    expect(wrapper.parentElement?.className ?? '').not.toMatch(/scroll/);
  });
});

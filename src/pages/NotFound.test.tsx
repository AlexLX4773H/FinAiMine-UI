import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../test/harness';
import NotFound from './NotFound';

describe('NotFound', () => {
  it('names the path', async () => {
    await renderApp(<NotFound />, { path: '/xyz' });
    expect(screen.getByText("There's no page at /xyz.")).toBeInTheDocument();
  });

  it('shows the path as text, never as markup', async () => {
    const { container } = await renderApp(<NotFound />, { path: '/<img src=x onerror=alert(1)>' });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/There's no page at \/.*img src=x/)).toBeInTheDocument();
  });

  it('links to Markets and opens search', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    await renderApp(<NotFound />, { path: '/xyz', palette: { open } });
    expect(screen.getByRole('link', { name: 'Go to Markets' })).toHaveAttribute('href', '/');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('go');
  });
});

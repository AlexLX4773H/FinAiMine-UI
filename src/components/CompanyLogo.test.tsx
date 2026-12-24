import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CompanyLogo, initials } from './CompanyLogo';

describe('CompanyLogo', () => {
  it('draws the linked logo without telling the other site which page asked', () => {
    const { container } = render(<CompanyLogo url="https://example.org/a.svg" name="Asian Paints" />);
    const image = container.querySelector('img')!;
    expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('alt', '');
  });

  it('falls back to initials when there is no logo or it does not load', () => {
    const { container, rerender } = render(<CompanyLogo url={null} name="Asian Paints" />);
    expect(container.firstElementChild).toHaveAttribute('data-initials', 'AP');
    // Drawn, not text: a copied cell or a search in the page finds only the name.
    expect(container.textContent).toBe('');
    rerender(<CompanyLogo url="https://example.org/gone.svg" name="Asian Paints" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('data-initials', 'AP');
    // A different link gets its own try.
    rerender(<CompanyLogo url="https://example.org/b.svg" name="Asian Paints" />);
    expect(container.querySelector('img')).not.toBeNull();
  });

  it.each([['ITC', 'IT'], ['Oil and Natural Gas', 'ON'], ['3M India', '3I'], ['', '']])('shortens %s', (name, short) =>
    expect(initials(name)).toBe(short),
  );
});

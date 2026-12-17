import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SampleRibbon } from './SampleRibbon';

const mockEnv = vi.hoisted(() => ({ dataMode: 'sample' as 'sample' | 'api' }));
vi.mock('../../env', () => ({ env: mockEnv }));

beforeEach(() => {
  mockEnv.dataMode = 'sample';
});

describe('SampleRibbon', () => {
  it('shows the fixed notice in sample mode', () => {
    render(<SampleRibbon />);
    expect(screen.getByText('SAMPLE DATA \u2014 not real prices')).toBeInTheDocument();
  });

  it('is a named region, so the notice is inside a landmark', () => {
    render(<SampleRibbon />);
    expect(screen.getByRole('region', { name: 'Sample data notice' })).toHaveTextContent('SAMPLE DATA \u2014 not real prices');
  });

  it('cannot be dismissed', () => {
    render(<SampleRibbon />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is absent against the real API', () => {
    mockEnv.dataMode = 'api';
    const { container } = render(<SampleRibbon />);
    expect(container).toBeEmptyDOMElement();
  });
});

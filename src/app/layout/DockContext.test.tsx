import { act, screen } from '@testing-library/react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { expect, it } from 'vitest';
import { useCountry } from '../country/CountryContext';
import { renderApp } from '../../test/harness';
import { DockProvider, useDockSlot, useDockSlotValue } from './DockContext';

it('never hands one country’s dock content to the other, not even for the render in between', async () => {
  const drawn: string[] = [];
  function Dock() {
    const { id } = useCountry();
    const { details } = useDockSlotValue();
    drawn.push(`${id}: ${typeof details === 'string' ? details : 'empty'}`);
    return <aside>{details}</aside>;
  }
  function Page({ text }: { text: string }) {
    useDockSlot({ details: text });
    return <h1>Page</h1>;
  }
  function Go() {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => void navigate('/us')}>
        Go US
      </button>
    );
  }
  await renderApp(
    <DockProvider>
      <Dock />
      <Go />
      <Routes>
        <Route path="/" element={<Page text="rupees" />} />
        <Route path="/us" element={<Page text="dollars" />} />
      </Routes>
    </DockProvider>,
  );
  expect(screen.getByText('rupees')).toBeInTheDocument();
  act(() => screen.getByRole('button', { name: 'Go US' }).click());
  expect(screen.getByText('dollars')).toBeInTheDocument();
  expect(drawn).toContain('in: rupees');
  expect(drawn).not.toContain('us: rupees');
});

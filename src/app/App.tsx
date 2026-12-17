import { BrowserRouter } from 'react-router-dom';
import { PaletteProvider } from './palette/PaletteContext';
import { Providers } from './providers';
import { RootErrorBoundary } from './RootErrorBoundary';
import { AppRoutes } from './routes';

export default function App() {
  return (
    <RootErrorBoundary>
      <Providers>
        <BrowserRouter>
          <PaletteProvider>
            <AppRoutes />
          </PaletteProvider>
        </BrowserRouter>
      </Providers>
    </RootErrorBoundary>
  );
}

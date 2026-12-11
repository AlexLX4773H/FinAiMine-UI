import { BrowserRouter } from 'react-router-dom';
import { PaletteProvider } from './palette/PaletteContext';
import { Providers } from './providers';
import { AppRoutes } from './routes';

export default function App() {
  return (
    <Providers>
      <BrowserRouter>
        <PaletteProvider>
          <AppRoutes />
        </PaletteProvider>
      </BrowserRouter>
    </Providers>
  );
}

import { BrowserRouter } from 'react-router-dom';
import { ChatSourceProvider } from '../data/chat/ChatSourceContext';
import { ChatRunProvider } from '../features/assistant/ChatRunProvider';
import { CountryProvider } from './country/CountryContext';
import { PaletteProvider } from './palette/PaletteContext';
import { Providers } from './providers';
import { RootErrorBoundary } from './RootErrorBoundary';
import { AppRoutes } from './routes';

export default function App() {
  return (
    <RootErrorBoundary>
      <Providers>
        <BrowserRouter>
          <CountryProvider>
            <ChatSourceProvider>
              <ChatRunProvider>
                <PaletteProvider>
                  <AppRoutes />
                </PaletteProvider>
              </ChatRunProvider>
            </ChatSourceProvider>
          </CountryProvider>
        </BrowserRouter>
      </Providers>
    </RootErrorBoundary>
  );
}

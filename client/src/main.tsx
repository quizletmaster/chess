import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router';
import { App } from './App';
import { IS_ARTIFACT } from './config';
import { AuthProvider } from './lib/auth';
import { OnlineProvider } from './online/OnlineProvider';
// Fonts are bundled (SIL Open Font License), so nothing loads from a font CDN.
import '@fontsource/barlow/latin-400';
import '@fontsource/barlow/latin-500';
import '@fontsource/barlow/latin-600';
import '@fontsource/barlow/latin-700';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/big-shoulders-display/latin-900';
import '@fontsource/caveat/latin-700';
import './styles.css';

// The artifact can't serve deep links, so it keeps the current page in memory.
const Router = IS_ARTIFACT ? MemoryRouter : BrowserRouter;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router>
      <AuthProvider>
        <OnlineProvider>
          <App />
        </OnlineProvider>
      </AuthProvider>
    </Router>
  </StrictMode>,
);

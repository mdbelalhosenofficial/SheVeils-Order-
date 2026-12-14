import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { MotionConfig } from 'motion/react';
import { registerSW } from 'virtual:pwa-register';
import { idbPersister, queryClient } from '@/lib/queryClient';
import { ThemeProvider } from '@/hooks/useTheme';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/hooks/useToast';
import { AuthProvider } from '@/hooks/useAuth';
import { isNativeApp } from '@/lib/native';
import App from './App';
import './index.css';

if (isNativeApp() || import.meta.env.DEV) {
  // Native APK bundles dist/ locally and Vite dev uses unbundled pre-deps; stale SWs cause React module mismatches
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker
      .getRegistrations()
      .then(async (regs) => {
        if (regs.length > 0) {
          await Promise.all(regs.map((r) => r.unregister()));
        }
        if ('caches' in window && regs.length > 0) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if (hadController && !sessionStorage.getItem('sheveils_sw_purged')) {
          sessionStorage.setItem('sheveils_sw_purged', '1');
          window.location.reload();
        }
      })
      .catch(() => {
        // ignore cleanup errors on restricted webviews
      });
  }
} else if (import.meta.env.PROD) {
  // Register PWA service worker cleanly for production browser/PWA users
  registerSW({
    immediate: true,
    onOfflineReady() {
      // Cached app shell ready for offline use
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: idbPersister,
        maxAge: 1000 * 60 * 60 * 24 * 7,
        dehydrateOptions: {
          shouldDehydrateQuery: (query) => query.state.status === 'success',
        },
      }}
    >
      <ThemeProvider>
        <I18nProvider>
          <ToastProvider>
            <AuthProvider>
              <MotionConfig reducedMotion="always">
                <BrowserRouter>
                  <App />
                </BrowserRouter>
              </MotionConfig>
            </AuthProvider>
          </ToastProvider>
        </I18nProvider>
      </ThemeProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
);

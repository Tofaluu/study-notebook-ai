import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { useThemeCustomization } from '@/hooks/use-theme';
import type { AuthMode } from '@/components/AuthView';
import { supabase } from '@/lib/supabase';
import { trackEvent } from '@/lib/analytics';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { warmServer } from '@workspace/api-client-react';
import { ThemeProvider } from 'next-themes';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import Home from '@/pages/home';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const AuthView = lazy(() => import('@/components/AuthView').then((m) => ({ default: m.AuthView })));
const StatsPage = lazy(() => import('@/pages/stats'));

const queryClient = new QueryClient();

function Router() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/stats">
          {() => (
            <Suspense fallback={<div className="min-h-screen bg-background" />}>
              <StatsPage />
            </Suspense>
          )}
        </Route>
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function isRecoveryUrl(): boolean {
  return (
    window.location.hash.includes('type=recovery') ||
    new URLSearchParams(window.location.search).get('type') === 'recovery'
  );
}

function App() {
  useThemeCustomization();
  const [authMode, setAuthMode] = useState<AuthMode>(() =>
    isRecoveryUrl() ? 'update-password' : 'login'
  );
  const [isAuthOpen, setIsAuthOpen] = useState(() => isRecoveryUrl());

  useEffect(() => {
    trackEvent('page_view', undefined, { onceKey: 'initial-page-view' });
    // Pre-warm Render backend when a real visitor opens the page so first query avoids cold-start delay
    if (typeof navigator === 'undefined' || !navigator.webdriver) {
      void warmServer();
    }

    const handler = (e: Event) => {
      const requestedMode = (e as CustomEvent<{ mode?: AuthMode }>)?.detail?.mode;
      const nextMode: AuthMode = requestedMode === 'signup' ? 'signup' : 'login';
      trackEvent('auth_open', { mode: nextMode });
      setAuthMode(nextMode);
      setIsAuthOpen(true);
    };
    window.addEventListener('open-auth', handler);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setAuthMode('update-password');
        setIsAuthOpen(true);
      }
    });

    return () => {
      window.removeEventListener('open-auth', handler);
      subscription.unsubscribe();
    };
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="study-notebook-theme">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <Router />
          </WouterRouter>
          <Toaster />
          {isAuthOpen && (
            <Suspense fallback={null}>
            <AuthView
              initialMode={authMode}
              onClose={() => {
                setIsAuthOpen(false);
                setAuthMode('login');
              }}
            />
            </Suspense>
          )}
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;

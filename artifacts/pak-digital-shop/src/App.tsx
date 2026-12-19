import { useEffect, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { Layout } from '@/components/layout';
import Overview from '@/pages/overview';
import BotStudio from '@/pages/bot-studio';
import Emojis from '@/pages/emojis';
import Products from '@/pages/products';
import Orders from '@/pages/orders';
import Payments from '@/pages/payments';
import Accounts from '@/pages/accounts';
import Reseller from '@/pages/reseller';
import Store from '@/pages/store';
import Automation from '@/pages/automation';
import Settings from '@/pages/settings';
import Legal from '@/pages/legal';
import AdminLogin from '@/pages/admin-login';
import TelegramWebApp from '@/pages/webapp';
import {
  ADMIN_AUTH_QUERY_KEY,
  applyStoreTheme,
  CUSTOMIZATION_QUERY_KEY,
  fetchAdminAuthStatus,
  fetchStoreCustomization,
  loadCachedTheme,
  SECRET_ADMIN_BASE,
} from '@/lib/theme-engine';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

function ThemeSync() {
  useEffect(() => {
    const cached = loadCachedTheme();
    if (cached) applyStoreTheme(cached);
  }, []);

  const q = useQuery({
    queryKey: CUSTOMIZATION_QUERY_KEY,
    queryFn: fetchStoreCustomization,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (q.data?.theme) {
      applyStoreTheme(q.data.theme);
    }
  }, [q.data?.theme]);

  return null;
}

function AdminPortalShell() {
  const auth = useQuery({
    queryKey: ADMIN_AUTH_QUERY_KEY,
    queryFn: fetchAdminAuthStatus,
    staleTime: 30_000,
  });

  if (auth.isLoading) {
    return (
      <div className="min-h-[100dvh] bg-background flex items-center justify-center text-xs text-muted-foreground">
        Verifying admin session...
      </div>
    );
  }

  if (!auth.data?.authenticated) {
    return <AdminLogin />;
  }

  return (
    <Layout isAdminMode>
      <RoutedErrorBoundary>
        <Switch>
          <Route path={SECRET_ADMIN_BASE} component={Overview} />
          <Route path={`${SECRET_ADMIN_BASE}/bot-studio`} component={BotStudio} />
          <Route path={`${SECRET_ADMIN_BASE}/emojis`} component={Emojis} />
          <Route path={`${SECRET_ADMIN_BASE}/products`} component={Products} />
          <Route path={`${SECRET_ADMIN_BASE}/orders`} component={Orders} />
          <Route path={`${SECRET_ADMIN_BASE}/payments`} component={Payments} />
          <Route path={`${SECRET_ADMIN_BASE}/accounts`} component={Accounts} />
          <Route path={`${SECRET_ADMIN_BASE}/automation`} component={Automation} />
          <Route path={`${SECRET_ADMIN_BASE}/settings`} component={Settings} />
          <Route component={Overview} />
        </Switch>
      </RoutedErrorBoundary>
    </Layout>
  );
}

function Router() {
  const [loc] = useLocation();
  const isAdminRoute = loc === SECRET_ADMIN_BASE || loc.startsWith(`${SECRET_ADMIN_BASE}/`);
  const isWebAppRoute = loc === '/app' || loc.startsWith('/app/');

  if (isAdminRoute) {
    return <AdminPortalShell />;
  }

  if (isWebAppRoute) {
    return (
      <RoutedErrorBoundary>
        <TelegramWebApp />
      </RoutedErrorBoundary>
    );
  }

  return (
    <Layout isAdminMode={false}>
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={Store} />
          <Route path="/store" component={Store} />
          <Route path="/reseller" component={Reseller} />
          <Route path="/legal" component={Legal} />
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
    </Layout>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeSync />
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;

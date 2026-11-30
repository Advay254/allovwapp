import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/app-shell';
import { runtimeConfig } from './lib/config';
import { RequireSession } from './lib/session';
import { ApiKeysPage } from './pages/api-keys';
import { MessagesPage } from './pages/messages';
import { NotFoundPage } from './pages/not-found';
import { OverviewPage } from './pages/overview';
import { PublicHomePage } from './pages/public-home';
import { SessionDetailPage } from './pages/session-detail';
import { SessionsPage } from './pages/sessions';
import { SettingsPage } from './pages/settings';
import { SignInPage } from './pages/sign-in';
import { WebhooksPage } from './pages/webhooks';

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 } },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function AppRoutes({ prefix }: { prefix: string }) {
  return (
    <Routes>
      <Route path="/" element={<PublicHomePage />} />
      <Route path={`${prefix}/login`} element={<SignInPage />} />
      <Route
        path={prefix}
        element={
          <RequireSession>
            <AppShell />
          </RequireSession>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="sessions" element={<SessionsPage />} />
        <Route path="sessions/:id" element={<SessionDetailPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="api-keys" element={<ApiKeysPage />} />
        <Route path="webhooks" element={<WebhooksPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export function App() {
  const { prefix } = runtimeConfig();
  return (
    <AppProviders>
      <BrowserRouter>
        <AppRoutes prefix={prefix} />
      </BrowserRouter>
    </AppProviders>
  );
}

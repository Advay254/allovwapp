import { ToastProvider } from './components/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/app-shell';
import { runtimeConfig } from './lib/config';
import { RequireSession } from './lib/session';
import { NotFoundPage } from './pages/not-found';
import { PublicHomePage } from './pages/public-home';
import { SignInPage } from './pages/sign-in';
import { GuestSignInPage } from './pages/guest-signin';

const ApiKeysPage = lazy(() =>
  import('./pages/api-keys').then((m) => ({ default: m.ApiKeysPage })),
);
const AuditPage = lazy(() => import('./pages/audit').then((m) => ({ default: m.AuditPage })));
const ChatsPage = lazy(() => import('./pages/chats').then((m) => ({ default: m.ChatsPage })));
const FlowsPage = lazy(() => import('./pages/flows').then((m) => ({ default: m.FlowsPage })));
const FlowEditorPage = lazy(() =>
  import('./pages/flow-editor').then((m) => ({ default: m.FlowEditorPage })),
);
const MembersPage = lazy(() => import('./pages/members').then((m) => ({ default: m.MembersPage })));
const ProfilePage = lazy(() => import('./pages/profile').then((m) => ({ default: m.ProfilePage })));
const OverviewPage = lazy(() =>
  import('./pages/overview').then((m) => ({ default: m.OverviewPage })),
);
const SessionDetailPage = lazy(() =>
  import('./pages/session-detail').then((m) => ({ default: m.SessionDetailPage })),
);
const SessionsPage = lazy(() =>
  import('./pages/sessions').then((m) => ({ default: m.SessionsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/settings').then((m) => ({ default: m.SettingsPage })),
);
const ViewOncePage = lazy(() =>
  import('./pages/view-once').then((m) => ({ default: m.ViewOncePage })),
);
const ToolsPage = lazy(() => import('./pages/tools').then((m) => ({ default: m.ToolsPage })));
const ScheduledPage = lazy(() =>
  import('./pages/scheduled').then((m) => ({ default: m.ScheduledPage })),
);
const StatusesPage = lazy(() =>
  import('./pages/statuses').then((m) => ({ default: m.StatusesPage })),
);
const WebhooksPage = lazy(() =>
  import('./pages/webhooks').then((m) => ({ default: m.WebhooksPage })),
);

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

export function AppRoutes({ prefix }: { prefix: string }) {
  return (
    <Routes>
      <Route path="/" element={<PublicHomePage />} />
      {/* The guest path has its own way in, and no password form. */}
      <Route
        path={`${prefix}/login`}
        element={prefix === runtimeConfig().guestPath ? <GuestSignInPage /> : <SignInPage />}
      />
      <Route
        path={prefix}
        element={
          <RequireSession>
            <AppShell />
          </RequireSession>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="chats" element={<ChatsPage />} />
        <Route path="tools" element={<ToolsPage />} />
        <Route path="scheduled" element={<ScheduledPage />} />
        <Route path="statuses" element={<StatusesPage />} />
        <Route path="view-once" element={<ViewOncePage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="sessions" element={<SessionsPage />} />
        <Route path="sessions/:id" element={<SessionDetailPage />} />
        <Route path="messages" element={<Navigate to="../chats" replace />} />
        <Route path="api-keys" element={<ApiKeysPage />} />
        <Route path="flows" element={<FlowsPage />} />
        <Route path="flows/:id" element={<FlowEditorPage />} />
        <Route path="webhooks" element={<WebhooksPage />} />
        <Route path="members" element={<MembersPage />} />
        <Route path="profile" element={<ProfilePage />} />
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

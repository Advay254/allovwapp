import {
  BookOpen,
  ChevronDown,
  CircleDot,
  Clock,
  Wrench,
  Eye,
  Workflow,
  Ellipsis,
  History,
  KeyRound,
  LayoutDashboard,
  MessageCircle,
  MessageSquare,
  Settings,
  Smartphone,
  Users,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { useGuestBlur } from '../lib/guest-blur';
import { absoluteTime } from '../lib/format';
import { Suspense, useState } from 'react';
import { BreadcrumbProvider } from './breadcrumbs';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { runtimeConfig } from '../lib/config';
import { useFlowPaletteItems } from '../lib/use-flow-palette';
import { useLiveStream } from '../lib/live';
import { useSession } from '../lib/session';
import { useDocumentTitle } from '../lib/use-title';
import { AccountMenu } from './account-menu';
import { CommandPalette, type PaletteItem } from './command-palette';
import { DbBanner } from './db-banner';
import { Logo } from './logo';
import { CardSkeleton } from './skeleton';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  external?: boolean;
}

interface NavGroup {
  /** Null for the first group, which has no heading. */
  heading: string | null;
  items: NavItem[];
}

const linkClass = (isActive: boolean) =>
  `flex min-h-11 items-center gap-3 rounded-md border-l-4 px-3 text-sm no-underline ${
    isActive
      ? 'border-brand bg-canvas font-semibold text-ink'
      : 'border-transparent text-muted hover:bg-canvas hover:text-ink'
  }`;

export function AppShell() {
  const session = useSession();
  const location = useLocation();
  const { prefix } = runtimeConfig();
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  useLiveStream();

  const role = session.data?.workspaces[0]?.role;
  const allGroups: NavGroup[] = [
    { heading: null, items: [{ to: prefix, label: 'Overview', icon: LayoutDashboard, end: true }] },
    {
      heading: 'Messaging',
      items: [
        { to: `${prefix}/sessions`, label: 'Sessions', icon: Smartphone },
        { to: `${prefix}/chats`, label: 'Chats', icon: MessageCircle },
        { to: `${prefix}/scheduled`, label: 'Scheduled', icon: Clock },
        { to: `${prefix}/tools`, label: 'Tools', icon: Wrench },
        { to: `${prefix}/statuses`, label: 'Statuses', icon: CircleDot },
        { to: `${prefix}/view-once`, label: 'View once', icon: Eye },
        { to: `${prefix}/messages`, label: 'Messages', icon: MessageSquare },
        { to: `${prefix}/flows`, label: 'Flows', icon: Workflow },
      ],
    },
    {
      heading: 'Developers',
      items: [
        { to: `${prefix}/api-keys`, label: 'API keys', icon: KeyRound },
        { to: `${prefix}/webhooks`, label: 'Webhooks', icon: Webhook },
        { to: '/docs', label: 'API reference', icon: BookOpen, external: true },
      ],
    },
    {
      heading: 'Workspace',
      items: [
        ...(role === 'owner' || role === 'admin'
          ? [{ to: `${prefix}/members`, label: 'Members', icon: Users }]
          : []),
        { to: `${prefix}/settings`, label: 'Settings', icon: Settings },
        { to: `${prefix}/audit`, label: 'Activity', icon: History },
      ],
    },
  ];
  const guest = role === 'guest';
  useGuestBlur(guest);
  const groups = guest
    ? allGroups.map((g) => ({
        ...g,
        items: g.items.filter(
          (i) =>
            !['Settings', 'API keys', 'Members', 'Tools', 'Webhooks', 'Activity'].includes(i.label),
        ),
      }))
    : allGroups;
  const flat = groups.flatMap((group) => group.items);
  const path = location.pathname.replace(/\/+$/, '');
  const title =
    flat.find(
      (item) => !item.end && !item.external && (path === item.to || path.startsWith(`${item.to}/`)),
    )?.label ?? 'Overview';
  useDocumentTitle(title);

  const palette: PaletteItem[] = groups.flatMap((group) =>
    group.items.map((item) => ({
      label: item.label,
      to: item.to,
      group: group.heading ?? 'Home',
      external: item.external,
    })),
  );
  const flowItems = useFlowPaletteItems();
  palette.push(
    { label: 'Your profile', to: `${prefix}/profile`, group: 'Workspace' },
    ...flowItems,
  );
  const username = session.data?.user.username ?? '';
  const workspace = session.data?.workspaces[0];
  const toggle = (heading: string) =>
    setCollapsed(
      collapsed.includes(heading)
        ? collapsed.filter((h) => h !== heading)
        : [...collapsed, heading],
    );

  const renderLink = (item: NavItem, onClick?: () => void) =>
    item.external ? (
      <a href={item.to} className={linkClass(false)}>
        <item.icon className="h-5 w-5" aria-hidden="true" />
        {item.label}
      </a>
    ) : (
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onClick}
        className={({ isActive }) => linkClass(isActive)}
      >
        <item.icon className="h-5 w-5" aria-hidden="true" />
        {item.label}
      </NavLink>
    );

  const mobileMain = ['Overview', 'Sessions', 'Chats', 'Messages'];
  const mobileItems = flat.filter((item) => mobileMain.includes(item.label));
  const mobileMore = flat.filter((item) => !mobileMain.includes(item.label));

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      {/* 1024 pixels and wider: sidebar */}
      <aside className="hidden border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="flex h-14 items-center px-5">
          <Logo />
        </div>
        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-2">
          {groups.map((group) => {
            const closed = group.heading !== null && collapsed.includes(group.heading);
            const listId = `nav-${group.heading ?? 'home'}`;
            return (
              <div key={group.heading ?? 'home'} className="mb-2">
                {group.heading ? (
                  <button
                    type="button"
                    onClick={() => toggle(group.heading as string)}
                    aria-expanded={!closed}
                    aria-controls={listId}
                    className="flex min-h-11 w-full items-center justify-between px-3 text-xs font-semibold uppercase tracking-wide text-muted"
                  >
                    {group.heading}
                    <ChevronDown
                      className={`h-4 w-4 ${closed ? '-rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                ) : null}
                <ul id={listId} className="space-y-1" hidden={closed}>
                  {group.items.map((item) => (
                    <li key={item.to}>{renderLink(item)}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        {workspace ? (
          <div className="border-t border-line px-5 py-4">
            <p className="text-xs text-muted">Workspace</p>
            <p className="truncate text-sm font-medium text-ink">{workspace.name}</p>
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-line bg-surface px-4 md:px-6">
          <Logo className="lg:hidden" />
          {/* 768 to 1023 pixels: links sit in the top bar */}
          <nav
            aria-label="Primary"
            className="hidden min-w-0 flex-1 overflow-x-auto md:block lg:hidden"
          >
            <ul className="flex gap-1 whitespace-nowrap">
              {flat
                .filter((item) => !item.external)
                .map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        `inline-flex min-h-11 items-center rounded-md px-2 text-sm no-underline ${
                          isActive
                            ? 'bg-canvas font-semibold text-ink underline decoration-brand decoration-2 underline-offset-8'
                            : 'text-muted hover:text-ink'
                        }`
                      }
                    >
                      {item.label}
                    </NavLink>
                  </li>
                ))}
            </ul>
          </nav>
          <nav aria-label="Breadcrumb" className="hidden min-w-0 lg:block">
            <ol className="flex items-center gap-2 text-sm text-muted">
              <li>{workspace?.name ?? 'Workspace'}</li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">
                <h1 className="font-display text-xl font-semibold text-ink">{title}</h1>
              </li>
            </ol>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <CommandPalette items={palette} />
            <AccountMenu username={username} />
          </div>
        </header>

        {guest ? (
          <div
            role="status"
            className="border-b border-warn bg-soft-warn px-4 py-2 text-sm text-ink"
          >
            Guest view: sensitive details are hidden. Access ends{' '}
            {session.data?.expiresAt ? absoluteTime(session.data.expiresAt) : 'soon'}.
          </div>
        ) : null}
        <DbBanner />

        <main
          id="main"
          className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-28 md:px-6 md:pb-10"
        >
          <BreadcrumbProvider>
            {(trail) => (
              <>
                {/^\/?.*\/flows\/[^/]+$/.test(location.pathname) ? null : trail}
                <Suspense fallback={<CardSkeleton rows={4} />}>
                  <Outlet />
                </Suspense>
              </>
            )}
          </BreadcrumbProvider>
        </main>
      </div>

      {/* Below 768 pixels: bottom navigation with large touch targets */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface md:hidden"
      >
        {moreOpen ? (
          <ul className="grid grid-cols-2 gap-1 border-b border-line p-2">
            {mobileMore.map((item) => (
              <li key={item.to}>{renderLink(item, () => setMoreOpen(false))}</li>
            ))}
          </ul>
        ) : null}
        <ul className="grid grid-cols-5">
          {mobileItems.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-4 px-0.5 text-center text-xs no-underline ${isActive ? 'border-brand font-semibold text-ink' : 'border-transparent text-muted'}`
                }
              >
                <item.icon className="h-5 w-5" aria-hidden="true" />
                {item.label}
              </NavLink>
            </li>
          ))}
          <li>
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(!moreOpen)}
              className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 border-t-4 border-transparent px-0.5 text-xs text-muted"
            >
              <Ellipsis className="h-5 w-5" aria-hidden="true" />
              More
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}

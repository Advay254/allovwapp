import {
  BookOpen,
  Building2,
  Code2,
  MessagesSquare,
  ChevronDown,
  CircleDot,
  Clock,
  Wrench,
  Eye,
  Workflow,
  History,
  KeyRound,
  LayoutDashboard,
  MessageCircle,
  Menu,
  X,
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
  `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm no-underline ${
    isActive
      ? 'bg-canvas font-bold text-deep shadow-[0_5px_12px_rgba(4,12,50,0.45)]'
      : 'font-medium text-on-deep hover:bg-white/10'
  }`;

const GROUP_ICONS: Record<string, LucideIcon> = {
  Messaging: MessagesSquare,
  Developers: Code2,
  Workspace: Building2,
};

export function AppShell() {
  const session = useSession();
  const location = useLocation();
  const { prefix } = runtimeConfig();
  // One group open at a time, and all of them closed to begin with.
  const [openGroup, setOpenGroup] = useState<string | null>(null);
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
  const isCurrent = (item: NavItem) =>
    !item.external && !item.end && (path === item.to || path.startsWith(`${item.to}/`));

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

  const close = () => setMoreOpen(false);

  return (
    <div className="min-h-screen bg-deep text-ink lg:flex">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      {moreOpen ? (
        <div
          aria-hidden="true"
          onClick={close}
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
        />
      ) : null}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-deep transition-transform lg:visible lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:translate-x-0 ${
          moreOpen ? 'translate-x-0' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-3 px-5 text-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface shadow-[0_5px_12px_rgba(4,12,50,0.45)]">
            <img src="/logo-symbol.svg" alt="" className="h-7 w-7" />
          </span>
          <span className="text-lg font-extrabold">AllovWapp</span>
          <button
            type="button"
            aria-label="Close menu"
            onClick={close}
            className="ml-auto flex h-11 w-11 items-center justify-center lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Primary" className="flex-1 space-y-3 overflow-y-auto px-3 pb-6 pt-2">
          {groups.map((group) => {
            const heading = group.heading;
            if (!heading)
              return (
                <ul key="home" className="side-group p-1">
                  {group.items.map((item) => (
                    <li key={item.to}>{renderLink(item, close)}</li>
                  ))}
                </ul>
              );
            const open = openGroup === heading;
            const holdsPage = group.items.some(isCurrent);
            const Icon = GROUP_ICONS[heading] ?? Settings;
            const listId = `nav-${heading.toLowerCase()}`;
            return (
              <div key={heading} className="side-group">
                <button
                  type="button"
                  onClick={() => setOpenGroup(open ? null : heading)}
                  aria-expanded={open}
                  aria-controls={listId}
                  className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-sm font-bold text-white"
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {heading}
                  {holdsPage && !open ? (
                    <span className="h-2 w-2 rounded-full bg-brand" aria-hidden="true" />
                  ) : null}
                  <ChevronDown
                    className={`ml-auto h-4 w-4 transition-transform ${open ? '' : '-rotate-90'}`}
                    aria-hidden="true"
                  />
                </button>
                <ul id={listId} hidden={!open} className="side-well">
                  {group.items.map((item) => (
                    <li key={item.to}>{renderLink(item, close)}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col bg-canvas lg:my-3 lg:mr-3 lg:rounded-lg">
        <header className="sticky top-2 z-20 mx-3 mt-2 flex min-h-14 items-center gap-3 rounded-full border border-white bg-surface px-2 shadow-card md:mx-6">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(true)}
            className="flex h-11 w-11 items-center justify-center soft-btn rounded-full text-deep lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 lg:pl-3">
            <p className="truncate text-[11px] text-muted">{workspace?.name}</p>
            <p className="truncate text-sm font-bold">{title}</p>
          </div>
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

        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-4 md:px-8">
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
    </div>
  );
}

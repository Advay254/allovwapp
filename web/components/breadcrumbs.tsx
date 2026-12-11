import { ChevronRight } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { runtimeConfig } from '../lib/config';

const LABELS: Record<string, string> = {
  sessions: 'Sessions',
  chats: 'Chats',
  messages: 'Messages',
  flows: 'Flows',
  webhooks: 'Webhooks',
  'api-keys': 'API keys',
  audit: 'Audit log',
  settings: 'Settings',
  statuses: 'Statuses',
  'view-once': 'View once',
  members: 'Members',
  profile: 'Profile',
};

const LabelContext = createContext<(label: string | null) => void>(() => undefined);

/** A page with a name of its own, such as a session or a flow, calls this so the trail shows it. */
export function useBreadcrumbLabel(label: string | null | undefined): void {
  const set = useContext(LabelContext);
  useEffect(() => {
    set(label ?? null);
    return () => set(null);
  }, [label, set]);
}

/** The one trail used everywhere: links to the parents, then the page you are on. */
export function BreadcrumbTrail({
  items,
  current,
  className = '',
}: {
  items: Array<{ to: string; text: string }>;
  current?: string;
  className?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className={`text-sm text-muted ${className}`}>
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((c, i) => (
          <li key={c.to} className="flex items-center gap-1">
            {i > 0 ? <ChevronRight className="h-4 w-4" aria-hidden="true" /> : null}
            <Link to={c.to} className="inline-flex min-h-11 items-center text-link">
              {c.text}
            </Link>
          </li>
        ))}
        {current ? (
          <li className="flex items-center gap-1">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
            <span aria-current="page" className="text-ink">
              {current}
            </span>
          </li>
        ) : null}
      </ol>
    </nav>
  );
}

export function BreadcrumbProvider({ children }: { children: (trail: ReactNode) => ReactNode }) {
  const [label, setLabel] = useState<string | null>(null);
  const { pathname } = useLocation();
  const { prefix } = runtimeConfig();
  const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname;
  const parts = rest.split('/').filter(Boolean);
  const crumbs = parts.map((part, i) => ({
    to: `${prefix}/${parts.slice(0, i + 1).join('/')}`,
    text:
      i === parts.length - 1 && i > 0 && label
        ? label
        : (LABELS[part] ?? (i > 0 ? 'Details' : part)),
  }));
  const trail =
    crumbs.length > 0 ? (
      <BreadcrumbTrail
        items={[{ to: prefix || '/', text: 'Overview' }, ...crumbs.slice(0, -1)]}
        current={crumbs[crumbs.length - 1]?.text}
        className="mb-3"
      />
    ) : null;
  return <LabelContext.Provider value={setLabel}>{children(trail)}</LabelContext.Provider>;
}

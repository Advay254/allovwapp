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
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link to={prefix || '/'} className="text-link">
              Overview
            </Link>
          </li>
          {crumbs.map((c, i) => (
            <li key={c.to} className="flex items-center gap-1">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
              {i === crumbs.length - 1 ? (
                <span aria-current="page" className="text-ink">
                  {c.text}
                </span>
              ) : (
                <Link to={c.to} className="text-link">
                  {c.text}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
    ) : null;
  return <LabelContext.Provider value={setLabel}>{children(trail)}</LabelContext.Provider>;
}

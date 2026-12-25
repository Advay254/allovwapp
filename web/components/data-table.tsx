import type { CSSProperties } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from './button';
import { ErrorBlock } from './error-block';
import { CardSkeleton } from './skeleton';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** The row header cell: the first column is read as the name of the row. */
  rowHeader?: boolean;
  align?: 'right';
}

interface Props<T> {
  caption: string;
  columns: Array<Column<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty: ReactNode;
  /** Cursor pagination: show a button while there is more, and call this to fetch the next page. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  minWidth?: string;
}

/** One table for the whole dashboard: loading, error and empty states, and cursor pagination. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  hasMore,
  loadingMore,
  onLoadMore,
  minWidth = '40rem',
}: Props<T>) {
  if (loading) return <CardSkeleton />;
  if (error) return <ErrorBlock error={error} onRetry={onRetry ?? (() => undefined)} />;
  if (rows.length === 0)
    return (
      <div className="rounded-lg border border-line bg-surface p-5 text-base text-ink">{empty}</div>
    );
  return (
    <div>
      <div className="overflow-hidden rounded-lg bg-surface shadow-card md:overflow-x-auto">
        {/* Below md each row is a card of labelled lines, so nothing runs off the screen. */}
        <table
          className="w-full text-left text-sm max-md:block max-md:[&_tbody]:block md:min-w-[var(--min)]"
          style={
            { '--min': typeof minWidth === 'number' ? `${minWidth}px` : minWidth } as CSSProperties
          }
        >
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-[var(--allov-well)] text-muted max-md:sr-only">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={`px-4 py-3 font-medium ${c.align === 'right' ? 'text-right' : ''}`}
                >
                  {c.header ? c.header : <span className="sr-only">Actions</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className="border-b border-line last:border-0 even:bg-canvas/50 hover:bg-soft-info max-md:block max-md:py-2"
              >
                {columns.map((c) =>
                  c.rowHeader ? (
                    <th
                      key={c.key}
                      scope="row"
                      className="px-4 py-3 text-left font-medium max-md:block max-md:py-1 max-md:text-base max-md:[overflow-wrap:anywhere]"
                    >
                      {c.cell(row)}
                    </th>
                  ) : (
                    <td
                      key={c.key}
                      className={`px-4 py-3 text-ink max-md:block max-md:py-1 max-md:[overflow-wrap:anywhere] ${c.align === 'right' ? 'text-right' : ''}`}
                    >
                      {c.header ? (
                        <span aria-hidden="true" className="block text-xs text-muted md:hidden">
                          {c.header}
                        </span>
                      ) : null}
                      {c.cell(row)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasMore ? (
        <div className="mt-3 text-center">
          <Button variant="secondary" loading={loadingMore} onClick={onLoadMore}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Filters kept in the address, so a refresh or a shared link shows the same view. */
export function useUrlFilters<T extends Record<string, string>>(
  defaults: T,
): [T, (patch: Partial<T>) => void] {
  const [params, setParams] = useSearchParams();
  const value = Object.fromEntries(
    Object.keys(defaults).map((k) => [k, params.get(k) ?? defaults[k]]),
  ) as T;
  const set = (patch: Partial<T>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === defaults[k]) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  return [value, set];
}

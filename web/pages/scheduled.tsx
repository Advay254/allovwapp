import { useState } from 'react';
import { Card } from '../components/card';
import { PageHeader } from '../components/page-header';
import { SelectField } from '../components/select-field';
import { ScheduledItems, useScheduled } from './scheduled-list';

export function ScheduledPage() {
  const [state, setState] = useState('scheduled');
  const [search, setSearch] = useState('');
  const list = useScheduled();
  const q = search.trim().toLowerCase();
  const items = (list.data?.items ?? []).filter(
    (i) => i.state === state && (!q || `${i.text} ${i.chatId}`.toLowerCase().includes(q)),
  );
  return (
    <>
      <PageHeader
        title="Scheduled"
        helper="Messages waiting to be sent, and what happened to them."
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SelectField
          label="Show"
          value={state}
          onChange={(e) => setState(e.target.value)}
          options={['scheduled', 'sent', 'missed', 'failed', 'cancelled'].map((value) => ({
            value,
            label: value === 'scheduled' ? 'Waiting' : value[0]?.toUpperCase() + value.slice(1),
          }))}
        />
        <input
          type="search"
          aria-label="Search scheduled messages"
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-h-11 rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
        />
      </div>
      <Card title="Messages">
        {items.length ? (
          <ScheduledItems items={items} showChat />
        ) : (
          <p className="text-sm text-muted">{list.isPending ? 'Loading.' : 'Nothing here.'}</p>
        )}
      </Card>
    </>
  );
}

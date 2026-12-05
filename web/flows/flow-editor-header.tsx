import { Archive, ChevronRight, Play, Redo2, Rocket, Settings as Cog, Undo2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { FlowDetail } from '@allov/shared';
import { Button } from '../components/button';
import { runtimeConfig } from '../lib/config';

interface Props {
  flow: FlowDetail;
  name: string;
  onName: (name: string) => void;
  readOnly: boolean;
  canWrite: boolean;
  saveLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onTest: () => void;
  publishing: boolean;
  publishBlocked: boolean;
  onPublish: () => void;
  unpublishing: boolean;
  onUnpublish: () => void;
  onSettings: () => void;
  archiving: boolean;
  onArchive: () => void;
}

/** Name, save state and the actions of the editor. */
export function FlowEditorHeader(p: Props) {
  const { prefix } = runtimeConfig();
  const { flow, name, readOnly, canWrite } = p;
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm text-muted">
        <Link to={`${prefix}/flows`} className="text-link">
          Flows
        </Link>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
        <span className="truncate text-ink">{name}</span>
      </nav>
      <label className="sr-only" htmlFor="flow-name">
        Flow name
      </label>
      <input
        id="flow-name"
        value={name}
        disabled={readOnly}
        onChange={(e) => p.onName(e.target.value)}
        maxLength={80}
        className="min-h-11 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 font-display text-lg font-semibold text-ink hover:border-line focus:border-line-strong"
      />
      <span className="text-sm text-muted" aria-live="polite">
        {p.saveLabel}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          icon={Undo2}
          disabled={!p.canUndo || readOnly}
          onClick={p.onUndo}
          aria-label="Undo"
        />
        <Button
          variant="secondary"
          icon={Redo2}
          disabled={!p.canRedo || readOnly}
          onClick={p.onRedo}
          aria-label="Redo"
        />
        <Button variant="secondary" icon={Play} onClick={p.onTest}>
          Test
        </Button>
        {canWrite ? (
          <Button
            icon={Rocket}
            loading={p.publishing}
            disabled={p.publishBlocked || flow.archived}
            onClick={p.onPublish}
          >
            {flow.published ? 'Publish changes' : 'Publish'}
          </Button>
        ) : null}
        {canWrite && flow.published ? (
          <Button variant="secondary" loading={p.unpublishing} onClick={p.onUnpublish}>
            Unpublish
          </Button>
        ) : null}
        {canWrite ? (
          <Button variant="secondary" icon={Cog} onClick={p.onSettings}>
            Settings
          </Button>
        ) : null}
        {canWrite ? (
          <Button variant="secondary" icon={Archive} loading={p.archiving} onClick={p.onArchive}>
            {flow.archived ? 'Unarchive' : 'Archive'}
          </Button>
        ) : null}
      </div>
    </header>
  );
}

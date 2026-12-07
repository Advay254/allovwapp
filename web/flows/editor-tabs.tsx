export type EditorPanel = 'steps' | 'canvas' | 'edit' | 'run';

/** Phones show one part of the editor at a time. This strip switches between them. */
export function EditorTabs({
  panel,
  onPanel,
}: {
  panel: EditorPanel;
  onPanel: (p: EditorPanel) => void;
}) {
  return (
    <div
      className="flex gap-1 border-b border-line bg-surface px-2 lg:hidden"
      role="tablist"
      aria-label="Editor sections"
    >
      {(['steps', 'canvas', 'edit'] as const).map((p) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={panel === p}
          onClick={() => onPanel(p)}
          className={`min-h-11 flex-1 border-b-2 px-3 text-sm font-medium ${panel === p ? 'border-ink text-ink' : 'border-transparent text-muted'}`}
        >
          {p === 'steps' ? 'Steps' : p === 'canvas' ? 'Canvas' : 'Edit'}
        </button>
      ))}
    </div>
  );
}

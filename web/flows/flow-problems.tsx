import type { FlowIssueBody } from '@allov/shared';

/** The list of things to fix before publishing. Pick one to jump to its step. */
export function FlowProblems({
  issues,
  errorCount,
  onSelect,
}: {
  issues: FlowIssueBody[];
  errorCount: number;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="border-t border-line bg-surface px-4 py-2 text-sm" aria-live="polite">
      {issues.length === 0 ? (
        <span className="text-ink">Problems found: none. Ready to publish.</span>
      ) : (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-medium text-ink">
            Problems found: {errorCount} to fix
            {issues.length > errorCount ? `, ${issues.length - errorCount} to check` : ''}
          </summary>
          <ul className="max-h-32 space-y-1 overflow-auto pb-2">
            {issues.map((i, k) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => i.nodeId && onSelect(i.nodeId)}
                  className="text-left text-ink hover:underline"
                >
                  {i.level === 'error' ? 'Fix: ' : 'Check: '}
                  {i.message}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

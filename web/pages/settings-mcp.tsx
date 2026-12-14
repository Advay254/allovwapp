import type { SettingsView } from '@allov/shared';
import { MCP_PATH } from '@allov/shared';
import { Toggle } from '../components/toggle';
import { SectionCard } from './settings-section';

/** Lets AI tools connect to this workspace through MCP, using an API key. */
export function McpCard({ view }: { view: SettingsView }) {
  const address = `${window.location.origin}${MCP_PATH}`;
  return (
    <SectionCard
      title="MCP for AI tools"
      description="Lets an AI assistant that supports MCP read sessions and messages, send messages and manage flows."
      view={view}
      build={(d) => ({ mcp: { enabled: d.mcp.enabled } })}
    >
      {(draft, set, disabled) => (
        <>
          <Toggle
            label="Allow MCP connections"
            info="On, AI assistants with a key can use this workspace."
            checked={draft.mcp.enabled}
            disabled={disabled}
            onChange={(enabled) => set({ ...draft, mcp: { enabled } })}
            help="When off, every MCP request is refused. The REST API is not affected."
          />
          <div>
            <p className="text-sm font-medium text-ink">Server address</p>
            <p className="mt-1 break-all rounded-md border border-line bg-canvas p-3 font-mono text-sm text-ink">
              {address}
            </p>
          </div>
          <p className="text-sm text-muted">
            Connect with an API key sent as <span className="font-mono">Authorization: Bearer</span>
            . The key decides which tools appear, so give it only the permissions it needs. Deleting
            things and anything that needs a password stay in the dashboard.
          </p>
        </>
      )}
    </SectionCard>
  );
}

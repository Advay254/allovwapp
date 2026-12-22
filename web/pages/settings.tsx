import { useSearchParams } from 'react-router-dom';
import { Banner } from '../components/banner';
import { PageHeader } from '../components/page-header';
import { useSession } from '../lib/session';
import { Card } from '../components/card';
import { SettingsPassword } from './settings-password';
import { SettingsPlatform, type PlatformCategory } from './settings-platform';
import { SettingsSecurity } from './settings-security';
import { SettingsWorkspace } from './settings-workspace';

const CATEGORIES = [
  ['system', 'System'],
  ['messaging', 'Messaging'],
  ['automation', 'Automation'],
  ['tools', 'Tools'],
  ['integrations', 'Integrations'],
  ['storage', 'Storage and data'],
  ['account', 'Account'],
] as const;

export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const category = CATEGORIES.find(([id]) => id === params.get('tab'))?.[0] ?? 'system';
  const session = useSession();
  const workspaceId = session.data?.workspaces[0]?.id;
  const role = session.data?.workspaces[0]?.role;
  return (
    <>
      <PageHeader
        title="Settings"
        helper="Manage your workspace and the places you are signed in."
      />
      {role !== 'owner' ? (
        <div className="mb-6">
          <Banner tone="info" title="Some settings are locked for your role">
            Only the owner can change storage, AI, security and MCP settings. An owner or admin can
            change sending rules, retention, flows and tools. Developers can change flow secrets.
            The server refuses anything else, even if a field looks editable.
          </Banner>
        </div>
      ) : null}
      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Settings category">
        {CATEGORIES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === category}
            onClick={() => setParams({ tab: id }, { replace: true })}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium ${id === category ? 'border-brand text-ink' : 'border-line text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-6">
        {category === 'system' ? (
          workspaceId ? (
            <SettingsWorkspace workspaceId={workspaceId} />
          ) : (
            <Card title="Workspace">
              <p className="text-sm text-muted">Your account does not belong to a workspace yet.</p>
            </Card>
          )
        ) : null}
        {category === 'account' ? (
          <>
            <SettingsPassword />
            <SettingsSecurity />
          </>
        ) : (
          <SettingsPlatform category={category as PlatformCategory} workspaceId={workspaceId} />
        )}
      </div>
    </>
  );
}

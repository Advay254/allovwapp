import { Cable, Database, Send, Server, UserRound, Workflow, Wrench } from 'lucide-react';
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
  ['system', 'System', 'Name and service', Server],
  ['messaging', 'Messaging', 'Sending rules', Send],
  ['automation', 'Automation', 'Flows and replies', Workflow],
  ['tools', 'Tools', 'What tools may do', Wrench],
  ['integrations', 'Integrations', 'AI and MCP', Cable],
  ['storage', 'Storage and data', 'Files and retention', Database],
  ['account', 'Account', 'Password and sign-ins', UserRound],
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
      <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <div
          role="group"
          aria-label="Settings category"
          className="grid grid-cols-2 gap-2 lg:sticky lg:top-24 lg:grid-cols-1 lg:gap-1 lg:rounded-lg lg:bg-surface lg:p-2 lg:shadow-card"
        >
          {CATEGORIES.map(([id, label, hint, Icon]) => {
            const on = id === category;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => setParams({ tab: id }, { replace: true })}
                className={`flex items-center gap-3 rounded-md p-2.5 text-left ${on ? 'bg-gradient-to-r from-deep to-blue-600 text-white shadow-lg shadow-blue-900/25' : 'bg-surface text-ink shadow-card hover:bg-soft-info lg:shadow-none'}`}
              >
                <Icon
                  className={`h-8 w-8 shrink-0 rounded-md p-2 ${on ? 'bg-white/15' : 'bg-soft-info text-link'}`}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-bold leading-tight">{label}</span>
                  <span
                    className={`block text-[11px] leading-tight ${on ? 'text-on-deep' : 'text-muted'}`}
                  >
                    {hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="min-w-0 space-y-4">
          {role !== 'owner' ? (
            <Banner tone="info" title="Some settings are locked for your role">
              Only the owner can change storage, AI, security and MCP settings. An owner or admin
              can change sending rules, retention, flows and tools. Developers can change flow
              secrets. The server refuses anything else, even if a field looks editable.
            </Banner>
          ) : null}
          {category === 'system' ? (
            workspaceId ? (
              <SettingsWorkspace workspaceId={workspaceId} />
            ) : (
              <Card title="Workspace">
                <p className="text-sm text-muted">
                  Your account does not belong to a workspace yet.
                </p>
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
      </div>
    </>
  );
}

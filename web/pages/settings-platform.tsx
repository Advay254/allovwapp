import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { DataCard } from './settings-data';
import { LimitsCard, MessagingCard } from './settings-messaging';
import { useSettings } from './settings-section';
import { AiCard, FlowLimitsCard, FlowSecretsCard } from './settings-flows';
import { McpCard } from './settings-mcp';
import { StorageCard } from './settings-storage';
import { ToolsCard } from './settings-tools';

export type PlatformCategory =
  | 'system'
  | 'messaging'
  | 'automation'
  | 'tools'
  | 'integrations'
  | 'storage';

export function SettingsPlatform({
  category,
  workspaceId,
}: {
  category: PlatformCategory;
  workspaceId?: string;
}) {
  const settings = useSettings();
  if (settings.isPending) return <CardSkeleton rows={4} />;
  if (settings.isError)
    return <ErrorBlock error={settings.error} onRetry={() => void settings.refetch()} />;
  const view = settings.data;
  const cards = {
    system: <LimitsCard view={view} />,
    messaging: <MessagingCard view={view} />,
    automation: <FlowLimitsCard view={view} />,
    tools: <ToolsCard view={view} />,
    integrations: (
      <>
        {workspaceId ? <AiCard view={view} workspaceId={workspaceId} /> : null}
        <FlowSecretsCard view={view} />
        <McpCard view={view} />
      </>
    ),
    storage: (
      <>
        <StorageCard view={view} />
        <DataCard view={view} />
      </>
    ),
  };
  return cards[category];
}

import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { DataCard } from './settings-data';
import { LimitsCard, MessagingCard } from './settings-messaging';
import { useSettings } from './settings-section';
import { AiCard, FlowLimitsCard, FlowSecretsCard } from './settings-flows';
import { McpCard } from './settings-mcp';
import { StorageCard } from './settings-storage';
import { ToolsCard } from './settings-tools';

export function SettingsPlatform({ workspaceId }: { workspaceId?: string }) {
  const settings = useSettings();
  if (settings.isPending) return <CardSkeleton rows={4} />;
  if (settings.isError)
    return <ErrorBlock error={settings.error} onRetry={() => void settings.refetch()} />;
  return (
    <>
      <MessagingCard view={settings.data} />
      <LimitsCard view={settings.data} />
      <FlowLimitsCard view={settings.data} />
      {workspaceId ? <AiCard view={settings.data} workspaceId={workspaceId} /> : null}
      <FlowSecretsCard view={settings.data} />
      <McpCard view={settings.data} />
      <StorageCard view={settings.data} />
      <ToolsCard view={settings.data} />
      <DataCard view={settings.data} />
    </>
  );
}

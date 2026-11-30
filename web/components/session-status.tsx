import { sessionStatusInfo } from '../lib/format';
import { StatusPill } from './status-pill';

export function SessionStatus({ status }: { status: string }) {
  const info = sessionStatusInfo(status);
  return <StatusPill tone={info.tone}>{info.label}</StatusPill>;
}

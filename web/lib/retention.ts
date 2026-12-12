import type { Settings } from '@allov/shared';

function span(hours: number): string {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? '1 day' : `${days} days`;
  }
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

/** Plain sentences built from the real retention settings. There is no cap on message count. */
export function retentionLines(retention: Settings['retention'], storageReady: boolean): string[] {
  const lines = [
    `Messages, chats, webhook events and other temporary data are kept for ${span(retention.temporaryHours)}. There is no limit on how many, only on how long.`,
    `Statuses and their files are kept for ${span(retention.statusHours)}.`,
    retention.captureViewOnce
      ? `View once files are kept for ${span(retention.viewOnceHours)}.`
      : 'View once files are not being saved.',
  ];
  lines.push(
    storageReady
      ? `Chat photos, videos, voice notes and documents are kept in your storage bucket and expire with their messages, after ${span(retention.temporaryHours)}. Files over 30 MB are not kept.`
      : 'Storage is not set up, so chat files are not kept here. They show only while WhatsApp still serves them, and files you send are not saved.',
  );
  return lines;
}

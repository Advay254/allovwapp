import type { MediaInfo } from '../provider/provider-index.js';
import { openInboundMedia } from '../messages/message-inbound-media.js';
import { once, spool, transfer, type Spooled } from './media-spool.js';

/**
 * A file that is not in storage is fetched from WhatsApp into a temporary file and kept for a few
 * minutes, so the player's range requests (seeking) do not download it again.
 */

const KEEP_MS = 5 * 60 * 1000;
const held = new Map<string, Spooled>();

export async function liveFile(
  messageId: string,
  sessionId: string,
  info: MediaInfo,
  maxBytes: number,
): Promise<Spooled> {
  const ready = held.get(messageId);
  if (ready) return ready;
  return once(`live:${messageId}`, async () => {
    const file = await transfer(async () =>
      spool(await openInboundMedia(sessionId, info), maxBytes),
    );
    held.set(messageId, file);
    setTimeout(() => {
      held.delete(messageId);
      void file.remove();
    }, KEEP_MS).unref();
    return file;
  });
}

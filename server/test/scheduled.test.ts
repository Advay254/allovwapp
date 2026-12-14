import { describe, expect, it } from 'vitest';
import { scheduledMessages } from '../db/schema-scheduled.js';
import { sendDue } from '../messages/scheduled.js';
import { startFresh, stop, TEST_DB } from './helpers.js';

describe.skipIf(!TEST_DB)('scheduled sends', () => {
  it('marks a send that is far past its time as missed', async () => {
    const { ctx, app } = await startFresh();
    const id = '00000000-0000-4000-8000-000000000001';
    await ctx.database.db.insert(scheduledMessages).values({
      id,
      workspaceId: id,
      sessionId: id,
      chatId: '254700000001@s.whatsapp.net',
      text: 'hi',
      runAt: new Date(Date.now() - 3_600_000),
    });
    await sendDue(ctx);
    const [row] = await ctx.database.db.select().from(scheduledMessages);
    expect(row?.state).toBe('missed');
    await stop(ctx, app);
  });

  it('keeps a file for a missed send so it can be sent again', async () => {
    const { ctx, app } = await startFresh();
    const id = '00000000-0000-4000-8000-000000000002';
    await ctx.database.db.insert(scheduledMessages).values({
      id,
      workspaceId: id,
      sessionId: id,
      chatId: '254700000001@s.whatsapp.net',
      text: '',
      runAt: new Date(Date.now() - 3_600_000),
      fileData: 'aGk=',
      fileName: 'a.txt',
      mimetype: 'text/plain',
      fileBytes: 2,
    });
    await sendDue(ctx);
    const [row] = await ctx.database.db.select().from(scheduledMessages);
    expect(row).toMatchObject({ state: 'missed', fileData: 'aGk=' });
    await stop(ctx, app);
  });
});

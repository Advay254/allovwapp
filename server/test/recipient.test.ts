import { describe, expect, it } from 'vitest';
import { messageTrigger } from '../flows/flow-triggers.js';
import { parseRecipient } from '../lib/phone.js';

describe('replying to the chat a message came from', () => {
  it.each(['254700000001@s.whatsapp.net', '99887766554433@lid', '120363000000000001@g.us'])(
    'accepts the address a flow trigger carries: %s',
    (chatId) => {
      const trigger = messageTrigger({ chatId, text: 'hi' });
      expect(parseRecipient(trigger.chatId ?? '')?.chatId).toBe(chatId);
    },
  );

  it('still refuses other input', () => {
    for (const bad of ['+254700000001', 'abc@s.whatsapp.net', 'status@broadcast', '0700000001']) {
      expect(parseRecipient(bad)).toBeNull();
    }
  });
});

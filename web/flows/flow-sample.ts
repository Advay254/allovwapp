export const TEXT_SAMPLE: Record<string, string> = {
  'trigger.message': JSON.stringify(
    { text: 'What is the price?', chatId: '254700000000@s.whatsapp.net', from: '254700000000' },
    null,
    2,
  ),
  'trigger.webhook': JSON.stringify({ name: 'Amina', amount: 1200 }, null, 2),
  'trigger.session_status': JSON.stringify(
    { status: 'disconnected', name: 'Main number' },
    null,
    2,
  ),
  'trigger.status_received': JSON.stringify({ from: '254700000000', text: 'Open today' }, null, 2),
  'trigger.error': JSON.stringify(
    { workflow: { name: 'Example' }, error: { message: 'It failed' } },
    null,
    2,
  ),
};

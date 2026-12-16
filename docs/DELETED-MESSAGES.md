# Deleted message recovery

When a person deletes a message for everyone, the message stays in the chat by default and is marked "This message was deleted" with the time. Text, media, voice notes, documents and stickers are kept. The message object shows `deleted: true` and `deletedAt`. The `message.deleted` webhook carries `text` and `hasMedia` while the setting is on.

- **Setting:** Settings, Sending rules, Keep deleted messages. A session can override it (on, off or follow the workspace) on its Number safety card.
- **Turning it off:** the dashboard says how many kept messages will be removed now, and removes their content and files when you confirm. Later deletes remove the content as before.
- **Files:** kept files stay in storage and are removed together with the message under the normal retention. Nothing is kept longer than ordinary messages.
- **Delete for me:** a message someone deletes only on their own phone is not visible to a linked device, so it cannot be recovered.
- **Edits** are unchanged.
- **Guests** see the marker, with the content masked.

This keeps content that a sender chose to delete. You are responsible for how it is used and for the privacy rules that apply to you.

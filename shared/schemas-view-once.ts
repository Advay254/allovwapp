import { Type, type Static } from '@sinclair/typebox';
import { NullableString, Uuid } from './schemas.js';

export const ViewOnceItemSchema = Type.Object({
  id: Uuid,
  sessionId: Uuid,
  chatId: Type.String(),
  /** The id WhatsApp gave the message, which links a capture to its chat bubble. */
  providerMessageId: Type.String(),
  senderJid: Type.String(),
  senderName: NullableString,
  /** What it holds: image, video or audio. */
  kind: Type.String(),
  caption: NullableString,
  mimetype: NullableString,
  size: Type.Union([Type.Integer(), Type.Null()]),
  hasFile: Type.Boolean(),
  /** A plain reason when the file was not saved, such as "Not saved: saving is switched off". */
  failure: NullableString,
  receivedAt: Type.String(),
  expiresAt: Type.String(),
});

export const ViewOnceListQuerySchema = Type.Object(
  {
    sessionId: Type.Optional(Uuid),
    chatId: Type.Optional(Type.String({ maxLength: 64 })),
  },
  { additionalProperties: false },
);

export const ViewOnceListSchema = Type.Object({
  items: Type.Array(ViewOnceItemSchema),
  /** False when no bucket is set up, so nothing can be saved. */
  storageReady: Type.Boolean(),
  /** False when saving is switched off in Settings. */
  capturing: Type.Boolean(),
});

export type ViewOnceItem = Static<typeof ViewOnceItemSchema>;
export type ViewOnceList = Static<typeof ViewOnceListSchema>;

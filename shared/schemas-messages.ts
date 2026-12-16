import { Type, type Static } from '@sinclair/typebox';
import { MAX_TEXT_LENGTH } from './constants.js';
import {
  DirectionSchema,
  Iso,
  MessageStatusSchema,
  MessageTypeSchema,
  NullableIso,
  NullableString,
  SendableTypeSchema,
  Uuid,
} from './schemas.js';

// Messages -------------------------------------------------------------------------------------

const ContactCardSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 100 }),
    phone: Type.String({ minLength: 5, maxLength: 20 }),
  },
  { additionalProperties: false },
);

export const SendMessageBodySchema = Type.Object(
  {
    to: Type.String({ minLength: 5, maxLength: 64 }),
    type: Type.Optional(SendableTypeSchema),
    text: Type.Optional(Type.String({ maxLength: MAX_TEXT_LENGTH })),
    caption: Type.Optional(Type.String({ maxLength: 1024 })),
    url: Type.Optional(Type.String({ maxLength: 2048 })),
    fileName: Type.Optional(Type.String({ maxLength: 200 })),
    latitude: Type.Optional(Type.Number({ minimum: -90, maximum: 90 })),
    longitude: Type.Optional(Type.Number({ minimum: -180, maximum: 180 })),
    placeName: Type.Optional(Type.String({ maxLength: 120 })),
    address: Type.Optional(Type.String({ maxLength: 240 })),
    contact: Type.Optional(ContactCardSchema),
    /** The id of a stored message to reply to (quote). */
    replyTo: Type.Optional(Uuid),
    /** Stickers only: the id of a stored picture or video message to turn into a sticker. */
    sourceMessageId: Type.Optional(Uuid),
    /** Stickers only: the pack and author names shown on the sticker. */
    stickerPack: Type.Optional(Type.String({ maxLength: 60 })),
    stickerAuthor: Type.Optional(Type.String({ maxLength: 60 })),
    /** Set false to skip the typing or recording indicator for this request. */
    simulate: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const UploadQuerySchema = Type.Object(
  {
    to: Type.String({ minLength: 5, maxLength: 64 }),
    type: SendableTypeSchema,
    caption: Type.Optional(Type.String({ maxLength: 1024 })),
    fileName: Type.Optional(Type.String({ maxLength: 200 })),
    replyTo: Type.Optional(Uuid),
    stickerPack: Type.Optional(Type.String({ maxLength: 60 })),
    stickerAuthor: Type.Optional(Type.String({ maxLength: 60 })),
    simulate: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const MessageSchema = Type.Object({
  id: Uuid,
  sessionId: Uuid,
  direction: DirectionSchema,
  chatId: Type.String(),
  type: MessageTypeSchema,
  text: NullableString,
  mediaRef: NullableString,
  hasMedia: Type.Boolean(),
  /** For received group messages: who wrote it, ready to show. */
  senderName: Type.Optional(NullableString),
  quoted: Type.Optional(
    Type.Union([
      Type.Object({
        /** The stored original, when it is still kept. */
        messageId: NullableString,
        senderName: Type.String(),
        type: Type.String(),
        text: NullableString,
      }),
      Type.Null(),
    ]),
  ),
  /** True when the file is kept in storage and expires with the message. */
  mediaKept: Type.Boolean(),
  /** A plain reason when the file could not be kept, such as "Not saved: too large". */
  mediaNote: Type.Union([Type.String(), Type.Null()]),
  mediaMimetype: NullableString,
  mediaSize: Type.Optional(Type.Union([Type.Integer(), Type.Null()])),
  mediaFilename: NullableString,
  quotedProviderId: NullableString,
  emoji: NullableString,
  sender: NullableString,
  meta: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
  providerMessageId: NullableString,
  status: MessageStatusSchema,
  error: NullableString,
  idempotencyKey: NullableString,
  createdAt: Iso,
  sentAt: NullableIso,
  deliveredAt: NullableIso,
  readAt: NullableIso,
  editedAt: NullableIso,
  deletedAt: NullableIso,
  /** True when the sender deleted it for everyone. The content is still here when it was kept. */
  deleted: Type.Boolean(),
});

export const MessageListQuerySchema = Type.Object(
  {
    sessionId: Type.Optional(Uuid),
    direction: Type.Optional(DirectionSchema),
    status: Type.Optional(MessageStatusSchema),
    chat: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
    before: Type.Optional(Type.String({ minLength: 10, maxLength: 40 })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);

export const MessageListSchema = Type.Object({
  items: Type.Array(MessageSchema),
  nextBefore: NullableString,
});

export type MessageDto = Static<typeof MessageSchema>;
export type MessageList = Static<typeof MessageListSchema>;

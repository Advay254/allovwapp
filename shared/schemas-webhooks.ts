import { Type, type Static } from '@sinclair/typebox';
import { WEBHOOK_EVENT_TYPES } from './constants.js';
import {
  Iso,
  NullableInt,
  NullableIso,
  NullableString,
  Uuid,
  WebhookEventTypeSchema,
} from './schemas.js';

// Webhooks -------------------------------------------------------------------------------------

export const WebhookCreateBodySchema = Type.Object(
  {
    url: Type.String({ minLength: 8, maxLength: 2048 }),
    events: Type.Array(WebhookEventTypeSchema, {
      minItems: 1,
      maxItems: WEBHOOK_EVENT_TYPES.length,
    }),
    /** Only events of this session. Leave out for every session. */
    sessionId: Type.Optional(Uuid),
  },
  { additionalProperties: false },
);

export const WebhookUpdateBodySchema = Type.Object(
  {
    url: Type.Optional(Type.String({ minLength: 8, maxLength: 2048 })),
    events: Type.Optional(
      Type.Array(WebhookEventTypeSchema, { minItems: 1, maxItems: WEBHOOK_EVENT_TYPES.length }),
    ),
    active: Type.Optional(Type.Boolean()),
    sessionId: Type.Optional(Type.Union([Uuid, Type.Null()])),
  },
  { additionalProperties: false },
);

export const WebhookEndpointSchema = Type.Object({
  id: Uuid,
  url: Type.String(),
  events: Type.Array(Type.String()),
  sessionId: Type.Union([Uuid, Type.Null()]),
  active: Type.Boolean(),
  createdAt: Iso,
  updatedAt: Iso,
});
export const WebhookEndpointListSchema = Type.Object({ items: Type.Array(WebhookEndpointSchema) });
export const WebhookEndpointCreatedSchema = Type.Object({
  endpoint: WebhookEndpointSchema,
  /** Shown once. Use it to verify the X-Allov-Signature header. */
  secret: Type.String(),
});

export const DeliveryListQuerySchema = Type.Object(
  {
    endpointId: Type.Optional(Uuid),
    status: Type.Optional(
      Type.Union([Type.Literal('pending'), Type.Literal('delivered'), Type.Literal('failed')]),
    ),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);

export const DeliverySchema = Type.Object({
  id: Uuid,
  endpointId: Uuid,
  eventId: Uuid,
  eventType: Type.String(),
  status: Type.Union([Type.Literal('pending'), Type.Literal('delivered'), Type.Literal('failed')]),
  attempts: Type.Integer(),
  nextAttemptAt: NullableIso,
  lastStatusCode: NullableInt,
  lastError: NullableString,
  createdAt: Iso,
  deliveredAt: NullableIso,
});
export const DeliveryListSchema = Type.Object({ items: Type.Array(DeliverySchema) });
export const DeliveryDetailSchema = Type.Intersect([
  DeliverySchema,
  Type.Object({ payload: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]) }),
]);

export type WebhookEndpointDto = Static<typeof WebhookEndpointSchema>;
export type WebhookEndpointList = Static<typeof WebhookEndpointListSchema>;
export type WebhookEndpointCreated = Static<typeof WebhookEndpointCreatedSchema>;
export type DeliveryDto = Static<typeof DeliverySchema>;
export type DeliveryList = Static<typeof DeliveryListSchema>;
export type DeliveryDetail = Static<typeof DeliveryDetailSchema>;

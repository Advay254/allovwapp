import { Type, type Static } from '@sinclair/typebox';
import { NullableString } from './schemas.js';

// Groups ---------------------------------------------------------------------------------------

export const GROUP_ACTIONS = ['add', 'remove', 'promote', 'demote'] as const;
export type GroupAction = (typeof GROUP_ACTIONS)[number];

export const GroupParticipantSchema = Type.Object({
  /** The WhatsApp address of the member. */
  id: Type.String(),
  /** Digits with the country code, or null when WhatsApp only shows a private address. */
  phone: NullableString,
  admin: Type.Union([Type.Literal('admin'), Type.Literal('superadmin'), Type.Null()]),
  /** True for the linked number itself. */
  self: Type.Boolean(),
});

export const GroupSummarySchema = Type.Object({
  /** The group address, ending in @g.us. */
  id: Type.String(),
  subject: Type.String(),
  size: Type.Integer(),
  /** True when only admins can write. */
  announce: Type.Boolean(),
});

export const GroupSchema = Type.Object({
  id: Type.String(),
  subject: Type.String(),
  description: NullableString,
  size: Type.Integer(),
  announce: Type.Boolean(),
  restrict: Type.Boolean(),
  createdAt: NullableString,
  /** True when the linked number is an admin of this group. */
  selfIsAdmin: Type.Boolean(),
  participants: Type.Array(GroupParticipantSchema),
});

export const GroupListSchema = Type.Object({ items: Type.Array(GroupSummarySchema) });

export const GroupParamsSchema = Type.Object(
  { id: Type.String({ format: 'uuid' }), groupId: Type.String({ minLength: 5, maxLength: 64 }) },
  { additionalProperties: false },
);

export const GroupParticipantsBodySchema = Type.Object(
  {
    action: Type.Union(GROUP_ACTIONS.map((value) => Type.Literal(value))),
    /** Phone numbers in digits with the country code, or member addresses from the group. */
    numbers: Type.Array(Type.String({ minLength: 5, maxLength: 64 }), {
      minItems: 1,
      maxItems: 50,
    }),
  },
  { additionalProperties: false },
);

export const GroupParticipantResultSchema = Type.Object({
  id: Type.String(),
  ok: Type.Boolean(),
  status: Type.String(),
});

export const GroupParticipantsResultSchema = Type.Object({
  results: Type.Array(GroupParticipantResultSchema),
});

export const GroupLockBodySchema = Type.Object(
  { announce: Type.Boolean() },
  { additionalProperties: false },
);

export const GroupTagBodySchema = Type.Object(
  {
    text: Type.Optional(Type.String({ maxLength: 1000 })),
    /** True to mention only the admins. */
    adminsOnly: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export type GroupDto = Static<typeof GroupSchema>;
export type GroupSummaryDto = Static<typeof GroupSummarySchema>;
export type GroupParticipantsResult = Static<typeof GroupParticipantsResultSchema>;

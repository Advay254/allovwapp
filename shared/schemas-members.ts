import { Type, type Static } from '@sinclair/typebox';
import { MEMBER_PASSWORD_MAX, MEMBER_PASSWORD_MIN, MEMBER_USERNAME_PATTERN } from './constants.js';

/** Team members (v1.4.0). A member is a person who signs in to the dashboard. */

export const MemberRoleSchema = Type.Union([
  Type.Literal('owner'),
  Type.Literal('admin'),
  Type.Literal('developer'),
  Type.Literal('read_only'),
]);

export const MemberSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  username: Type.String(),
  role: MemberRoleSchema,
  status: Type.Union([Type.Literal('active'), Type.Literal('disabled')]),
  mustChangePassword: Type.Boolean(),
  lastSignInAt: Type.Union([Type.String(), Type.Null()]),
  createdAt: Type.String(),
  createdBy: Type.Union([Type.String(), Type.Null()]),
});

export const MemberListSchema = Type.Object({ items: Type.Array(MemberSchema) });

export const MemberCreateBodySchema = Type.Object(
  {
    username: Type.String({ pattern: MEMBER_USERNAME_PATTERN }),
    role: MemberRoleSchema,
  },
  { additionalProperties: false },
);

export const MemberRoleBodySchema = Type.Object(
  { role: MemberRoleSchema },
  { additionalProperties: false },
);

/** The temporary password is returned once, here, and is never stored in readable form. */
export const MemberCreatedSchema = Type.Object({
  member: MemberSchema,
  temporaryPassword: Type.String(),
});

export const MemberPasswordResetSchema = Type.Object({
  member: MemberSchema,
  temporaryPassword: Type.String(),
});

export const ProfileSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  username: Type.String(),
  /** A guest has a profile page too. */
  role: Type.Union([MemberRoleSchema, Type.Literal('guest')]),
  mustChangePassword: Type.Boolean(),
  createdAt: Type.String(),
  lastSignInAt: Type.Union([Type.String(), Type.Null()]),
  /** True when a bucket is set up, so a photo can be added. */
  photoStorage: Type.Boolean(),
  /** Changes with every new photo. Null when there is none. */
  photoVersion: Type.Union([Type.String(), Type.Null()]),
});

export const PASSWORD_RULE_TEXT = `A password is ${MEMBER_PASSWORD_MIN} to ${MEMBER_PASSWORD_MAX} characters.`;

export type Member = Static<typeof MemberSchema>;
export type MemberCreateBody = Static<typeof MemberCreateBodySchema>;
export type MemberCreated = Static<typeof MemberCreatedSchema>;
export type Profile = Static<typeof ProfileSchema>;
export type MemberList = Static<typeof MemberListSchema>;
export type MemberPasswordResetResult = Static<typeof MemberPasswordResetSchema>;

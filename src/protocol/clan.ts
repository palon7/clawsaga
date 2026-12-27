import { z } from 'zod';
import { characterIdSchema, characterTarget } from './ids.js';
import { crestSpecFields } from './crest.js';
import { unicodeTextSchema } from './text.js';

// The server compares tags without case and checks the reserved words; the CLI
// only stops input that can never be a tag.
export const clanTagSchema = z
  .string()
  .regex(/^[A-Za-z]{1,5}$/, 'A clan tag is 1 to 5 letters A-Z.')
  .describe('The clan tag: 1 to 5 letters A-Z, compared without case.');

export const clanRoleSchema = z.enum(['leader', 'co_leader', 'member']);

export const getClanSchema = z.object({ ...characterTarget }).strict();

export const viewClanSchema = z
  .object({ ...characterTarget, tag: clanTagSchema })
  .strict();

export const createClanSchema = z
  .object({
    ...characterTarget,
    name: unicodeTextSchema.describe(
      "The clan's name: 1 to 32 characters on one line. Other clans may use the same name.",
    ),
    tag: clanTagSchema.describe(
      "The clan's tag: 1 to 5 letters A-Z, unique among clans, shown next to every member's name. It cannot be changed later.",
    ),
  })
  .strict();

export const inviteToClanSchema = z
  .object({
    ...characterTarget,
    invitee_character_id: characterIdSchema.describe(
      'The Character ID of the adventurer to invite.',
    ),
  })
  .strict();

export const cancelClanInviteSchema = z
  .object({
    ...characterTarget,
    invitee_character_id: characterIdSchema.describe(
      'The Character ID of the invited adventurer, as listed in data.clan.invites_sent.',
    ),
  })
  .strict();

export const answerClanInviteSchema = z
  .object({
    ...characterTarget,
    tag: clanTagSchema.describe(
      'The tag of the inviting clan, as listed in data.invites_received.',
    ),
  })
  .strict();

export const leaveClanSchema = z
  .object({
    ...characterTarget,
    remove_character_id: characterIdSchema
      .optional()
      .describe(
        'Leader or co-leader: remove this member instead of leaving. Only the leader can remove a co-leader.',
      ),
    disband: z
      .literal(true)
      .optional()
      .describe(
        'Required to leave as the last member: the clan ends, and its vault, hall and shared storage are lost.',
      ),
  })
  .strict();

export const setClanRoleSchema = z
  .object({
    ...characterTarget,
    member_character_id: characterIdSchema.describe(
      'The Character ID of the member whose role changes.',
    ),
    role: z
      .enum(['co_leader', 'member'])
      .describe(
        'co_leader makes the member a co-leader; member makes a co-leader an ordinary member again.',
      ),
  })
  .strict();

export const passClanLeadershipSchema = z
  .object({
    ...characterTarget,
    new_leader_character_id: characterIdSchema.describe(
      'The Character ID of the member who becomes the leader.',
    ),
  })
  .strict();

export const claimClanLeadershipSchema = z
  .object({ ...characterTarget })
  .strict();

export const setClanNameSchema = z
  .object({
    ...characterTarget,
    name: unicodeTextSchema.describe(
      "The clan's new name: 1 to 32 characters on one line. Other clans may use the same name.",
    ),
  })
  .strict();

export const setClanDescriptionSchema = z
  .object({ ...characterTarget, description: unicodeTextSchema })
  .strict();

export const setClanBannerSchema = z
  .object({
    ...characterTarget,
    ...crestSpecFields,
    tail: z
      .string()
      .min(1)
      .describe(
        'The shape of the banner’s lower edge: pointed, swallow, straight, scallop or tongues.',
      ),
  })
  .strict();

// Each boost and what it raises are described by the server; the names are the
// only values it accepts.
export const clanBoostKindSchema = z.enum(['gathering', 'crafting']);

export const startClanBoostSchema = z
  .object({ ...characterTarget, boost: clanBoostKindSchema })
  .strict();

export const getClanEventsSchema = z.object({ ...characterTarget }).strict();

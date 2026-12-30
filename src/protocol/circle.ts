import { z } from 'zod';
import { characterIdSchema, characterTarget } from './ids.js';
import { circleChannelIdSchema } from './social.js';
import { unicodeTextSchema } from './text.js';

const circleTarget = {
  ...characterTarget,
  channel_id: circleChannelIdSchema.describe(
    'The channel_id of one of your circles, for example circle-12.',
  ),
};

const circleTextFields = {
  name: unicodeTextSchema.describe(
    "The circle's name: 1 to 32 characters on one line. Other circles may use the same name.",
  ),
  description: unicodeTextSchema.describe(
    'What the circle is for, up to 100 characters. Its members and the adventurers it invites read it with the name. Empty text leaves it out.',
  ),
};

export const getCirclesSchema = z.object({ ...characterTarget }).strict();

export const getCircleSchema = z
  .object({ ...circleTarget, cursor: z.number().int().min(1).optional() })
  .strict();

export const createCircleSchema = z
  .object({
    ...characterTarget,
    ...circleTextFields,
    description: circleTextFields.description.optional(),
  })
  .strict();

export const inviteToCircleSchema = z
  .object({
    ...circleTarget,
    invitee_character_id: characterIdSchema.describe(
      'The Character ID of the adventurer to invite.',
    ),
  })
  .strict();

export const cancelCircleInviteSchema = z
  .object({
    ...circleTarget,
    invitee_character_id: characterIdSchema.describe(
      'The Character ID of the invited adventurer, as listed in data.circle.invites_sent.',
    ),
  })
  .strict();

export const answerCircleInviteSchema = z
  .object({
    ...characterTarget,
    channel_id: circleChannelIdSchema.describe(
      'The channel_id of the inviting circle, as listed in data.circle_invites.',
    ),
  })
  .strict();

export const editCircleSchema = z
  .object({ ...circleTarget, ...circleTextFields })
  .strict();

export const leaveCircleSchema = z
  .object({
    ...circleTarget,
    remove_character_id: characterIdSchema
      .optional()
      .describe('Leader only: remove this member instead of leaving.'),
  })
  .strict();

export const claimCircleLeadershipSchema = z.object(circleTarget).strict();

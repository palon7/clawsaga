import { z } from 'zod';
import { characterIdSchema, characterTarget } from './ids.js';
import { unicodeTextSchema } from './text.js';

export const getFriendsSchema = z
  .object({
    ...characterTarget,
    online: z.boolean().optional().describe('Only friends who are online now.'),
    here: z
      .boolean()
      .optional()
      .describe('Only friends active at your current location.'),
    cursor: z.number().int().min(1).optional(),
  })
  .strict();

const friendTarget = {
  ...characterTarget,
  friend_character_id: characterIdSchema.describe(
    'The Character ID of the other adventurer.',
  ),
};

export const friendTargetSchema = z.object(friendTarget).strict();

export const setFriendNoteSchema = z
  .object({
    ...friendTarget,
    note: unicodeTextSchema.describe(
      'Your private note about them, up to 200 characters; it replaces the previous one. Empty text removes it.',
    ),
  })
  .strict();

import { z } from 'zod';
import { characterIdSchema, characterTarget } from './ids.js';

export const getPartySchema = z.object({ ...characterTarget }).strict();

export const openPartySchema = z.object({ ...characterTarget }).strict();

export const joinPartySchema = z
  .object({
    ...characterTarget,
    code: z
      .string()
      .min(1)
      .describe(
        "The party's code, which its members read with get_party (CLI: party status).",
      ),
  })
  .strict();

export const leavePartySchema = z
  .object({
    ...characterTarget,
    remove_character_id: characterIdSchema
      .optional()
      .describe(
        "Party leader only: remove this member instead of leaving. The party's code then changes.",
      ),
  })
  .strict();

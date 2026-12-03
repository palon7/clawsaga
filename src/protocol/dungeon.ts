import { z } from 'zod';
import { combatIdSchema } from './combat.js';
import { characterTarget } from './ids.js';

export const dungeonIncludeSchema = z.enum(['map']);
export const dungeonReportIncludeSchema = z.enum(['frames']);

// The server limits the number of targets.
export const getDungeonSchema = z
  .object({
    ...characterTarget,
    include: z
      .array(dungeonIncludeSchema)
      .optional()
      .describe(
        'map: add every room of the run with its kind, reward and exits, and the enemies of the layout. Without it, a run lists only the rooms you can move to now.',
      ),
  })
  .strict();

export const enterDungeonSchema = z
  .object({
    ...characterTarget,
    dungeon_id: combatIdSchema,
    layer: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "Blue Abyss only: the layer to challenge, required to start a run. You can choose up to the layer after the deepest you have cleared, or any layer whose level is at most your job level. Leave it out to join your party's run, whose layer you must be able to choose.",
      ),
  })
  .strict();

export const readyDungeonSchema = z
  .object({
    ...characterTarget,
    auto: z
      .boolean()
      .optional()
      .describe(
        'true: stay ready for every room from now on. false: stop that. Either way, this call marks you ready.',
      ),
    targets: z
      .array(combatIdSchema)
      .optional()
      .describe(
        "Enemy IDs in the order you attack them. Enemies you leave out follow in the room order. An empty list clears it. While your list is empty, you attack in the order of the leader's targets, so a leader's list also sets the order for every member without one; if the leader's is empty too, you attack in the room order.",
      ),
  })
  .strict();

export const advanceDungeonSchema = z
  .object({
    ...characterTarget,
    to: combatIdSchema.describe('A room listed in next_rooms.'),
    step: z
      .number()
      .int()
      .nonnegative()
      .describe('run.step from the latest dungeon response you have read.'),
  })
  .strict();

export const leaveDungeonSchema = z.object({ ...characterTarget }).strict();

export const getDungeonReportSchema = z
  .object({
    ...characterTarget,
    room: combatIdSchema.optional(),
    attempt: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        'Which try at the room, counted from 1. Defaults to the latest.',
      ),
    include: z
      .array(dungeonReportIncludeSchema)
      .optional()
      .describe('frames: add every tick of the battle named by room.'),
  })
  .strict();

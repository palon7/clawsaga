import { z } from 'zod';
import { combatIdSchema } from './combat.js';
import {
  characterTarget,
  itemIdSchema,
  instanceIdSchema,
  itemQualitySchema,
  uuidSchema,
} from './ids.js';

export const getQuestsSchema = z
  .object({
    ...characterTarget,
    before: z.number().int().positive().optional(),
    active_only: z.boolean().optional(),
  })
  .strict();

export const getQuestBoardSchema = z.object(characterTarget).strict();
const questNumber = z.number().int().min(1);

export const acceptQuestSchema = z
  .object({
    ...characterTarget,
    offer_id: uuidSchema.optional(),
    fixed_quest_id: combatIdSchema.optional(),
    goal_id: questNumber.optional(),
    commit_faction: z.boolean().optional(),
  })
  .strict()
  .refine(
    (input) =>
      [input.offer_id, input.fixed_quest_id, input.goal_id].filter(
        (source) => source !== undefined,
      ).length === 1,
    { message: 'Supply exactly one of offer_id, fixed_quest_id and goal_id' },
  )
  .refine(
    (input) =>
      input.commit_faction === undefined || input.goal_id !== undefined,
    { message: 'commit_faction requires goal_id' },
  );

export const deliverGoalSchema = z
  .object({
    ...characterTarget,
    goal_id: questNumber,
    item_id: itemIdSchema,
    quantity: questNumber,
    allow_quality: itemQualitySchema.optional(),
  })
  .strict();

export const donateGoalSchema = z
  .object({
    ...characterTarget,
    goal_id: questNumber,
    gold: questNumber,
    request_id: uuidSchema,
  })
  .strict();

export const getGoalRankingSchema = z
  .object({
    ...characterTarget,
    goal_id: questNumber.optional(),
    by: z.enum(['points', 'gold']).optional(),
    after: questNumber.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.goal_id !== undefined ||
      (input.after === undefined && input.by === undefined),
    { message: 'after and by require goal_id' },
  );

export const claimQuestSchema = z
  .object({
    ...characterTarget,
    quest_number: questNumber.optional(),
    goal_id: questNumber.optional(),
    instance_ids: z.array(instanceIdSchema).min(1).optional(),
    allow_quality: itemQualitySchema.optional(),
  })
  .strict()
  .refine(
    (input) =>
      (input.quest_number !== undefined) !== (input.goal_id !== undefined),
    { message: 'Supply exactly one of quest_number and goal_id' },
  )
  .refine((input) => !input.instance_ids || input.quest_number !== undefined, {
    message: 'instance_ids requires quest_number',
  });

export const discardQuestSchema = z
  .object({ ...characterTarget, quest_number: questNumber })
  .strict();

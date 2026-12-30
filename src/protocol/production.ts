import { z } from 'zod';
import {
  itemIdSchema as itemId,
  characterTarget,
  skillIdSchema,
  activityIdSchema,
  instanceIdSchema,
  itemQualitySchema,
  equipmentSlotSchema,
} from './ids.js';
import { locationIdSchema } from './movement.js';

export const gatherSchema = z
  .object({ ...characterTarget, item_id: itemId })
  .strict();

export const fishSchema = z
  .object({ ...characterTarget, bait_item_id: itemId })
  .strict();

export const readItemSchema = z
  .object({ ...characterTarget, item_id: itemId })
  .strict();

export const digSchema = z.object({ ...characterTarget }).strict();

export const getRecipesSchema = z
  .object({
    ...characterTarget,
    location_id: locationIdSchema.optional(),
    skill_id: skillIdSchema.optional(),
    output_item_id: itemId.optional(),
    recipe_id: z.string().min(1).optional(),
  })
  .strict();

export const itemKindSchema = z.enum([
  'equipment',
  'consumable',
  'material',
  'fishing',
  'furniture',
  'tool',
]);

const itemFilter = {
  kind: itemKindSchema.optional(),
  slot: equipmentSlotSchema.optional(),
};

export const getItemsSchema = z
  .object({
    ...characterTarget,
    query: z.string().min(1).optional(),
    ...itemFilter,
    item_id: itemId.optional(),
  })
  .strict();

export const craftSchema = z
  .object({
    ...characterTarget,
    recipe_id: z.string().min(1),
    max_fee_per_lot: z.number().int().min(0).optional(),
    rush: z.boolean().optional(),
    use_fine_materials: z.boolean().optional(),
    request_id: z.uuid(),
  })
  .strict();

export const stopActivitySchema = z
  .object({ ...characterTarget, activity_id: activityIdSchema })
  .strict();

export const getShopSchema = z
  .object({ ...characterTarget, ...itemFilter })
  .strict();

export const buySchema = z
  .object({
    ...characterTarget,
    item_id: itemId,
    quantity: z.number().int().positive().optional(),
    max_payment: z.number().int().min(0).optional(),
    request_id: z.uuid(),
  })
  .strict();

export const sellShopItemsSchema = z
  .object({
    ...characterTarget,
    instance_ids: z.array(instanceIdSchema).min(1),
    include_valuable: z.boolean().optional(),
  })
  .strict();

export const equipSchema = z
  .object({ ...characterTarget, instance_id: instanceIdSchema })
  .strict();

export const repairMethodSchema = z.enum(['kit', 'npc']);

export const repairSchema = z
  .object({
    ...characterTarget,
    instance_id: instanceIdSchema,
    method: repairMethodSchema,
  })
  .strict();

export const expandBagSchema = z
  .object({ ...characterTarget, tier: z.number().int().min(1) })
  .strict();

export const discardItemSchema = z
  .object({
    ...characterTarget,
    target: z.discriminatedUnion('kind', [
      z
        .object({
          kind: z.literal('stack'),
          item_id: itemId,
          quantity: z.number().int().positive(),
          quality: itemQualitySchema.optional(),
        })
        .strict(),
      z
        .object({
          kind: z.literal('individual'),
          instance_id: instanceIdSchema,
        })
        .strict(),
    ]),
  })
  .strict();

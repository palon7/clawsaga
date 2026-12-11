import { z } from 'zod';

export const localeSchema = z.enum(['ja', 'en']);
export const jobSchema = z.enum(['warrior', 'rogue', 'mage', 'priest', 'bard']);
export const characterIdSchema = z.string().regex(/^[A-Za-z0-9_-]{12}$/);
export const characterTarget = {
  character_id: characterIdSchema,
  locale: localeSchema.optional(),
};

export const discriminatorSchema = z.string().regex(/^[0-9]{4}$/);
export const uuidSchema = z.uuid();
// Activities are numbered per character; equipment and drops use short IDs.
export const activityIdSchema = z.number().int().min(1);
export const instanceIdSchema = z.string().regex(/^[0-9a-z]{10}$/);
export const dropIdSchema = instanceIdSchema;
export const itemIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
export const itemQualitySchema = z.enum(['standard', 'fine', 'superior']);
export const equipmentSlotSchema = z.enum([
  'main_hand',
  'off_hand',
  'body',
  'head',
  'leg',
  'foot',
  'hands',
  'neck',
  'gathering_tool',
]);

export const skillIdSchema = z.enum([
  'mining',
  'gathering',
  'smithing',
  'crafting',
  'alchemy',
  'cooking',
  'enchanting',
  'fishing',
]);

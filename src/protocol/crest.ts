import { z } from 'zod';
import { characterIdSchema, localeSchema } from './ids.js';

const presentation = {
  locale: localeSchema.optional(),
};

const target = {
  character_id: characterIdSchema.describe('The immutable Character ID.'),
};

export const crestSpecFields = {
  field: z.string().min(1),
  line: z.string().min(1).optional(),
  primary: z.string().min(1),
  secondary: z.string().min(1).optional(),
  charge_color: z.string().min(1),
  charge: z.string().min(1),
};

export const crestSpecSchema = z.object(crestSpecFields).strict();

export const getCrestSchema = z.object({ ...target, ...presentation }).strict();

export const getCrestOptionsSchema = z.object(presentation).strict();

export const previewCrestSchema = z
  .object({ ...crestSpecFields, ...presentation })
  .strict();

export const updateCrestSchema = z
  .object({ ...target, ...crestSpecFields, ...presentation })
  .strict();

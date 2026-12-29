import { z } from 'zod';
import {
  characterTarget,
  equipmentSlotSchema,
  itemIdSchema as itemId,
  itemQualitySchema,
  uuidSchema,
  instanceIdSchema,
} from './ids.js';
import { locationIdSchema } from './movement.js';

const change = { ...characterTarget, request_id: uuidSchema };
const positiveInteger = z.number().int().positive();
export const marketSourceSchema = z.enum(['carried', 'storage']);
export const marketSectionSchema = z.enum(['orders', 'listings', 'trades']);

export const getMarketSchema = z
  .object({
    ...characterTarget,
    town_id: locationIdSchema.optional(),
    item_id: itemId.optional(),
    item_ids: z.array(itemId).min(1).optional(),
    slot: equipmentSlotSchema.optional(),
    full: z.boolean().optional(),
    quality: itemQualitySchema.optional(),
    levels: z.number().int().min(1).optional(),
    cursor: z.number().int().positive().optional(),
    max_price: positiveInteger.optional(),
    minimum_durability: z.number().int().nonnegative().optional(),
  })
  .strict();

export const getMyMarketSchema = z
  .object({
    ...characterTarget,
    section: marketSectionSchema.optional(),
    cursor: z.number().int().positive().optional(),
  })
  .strict();

const sellStack = z.strictObject({
  item_id: itemId,
  quality: itemQualitySchema.optional(),
  quantity: positiveInteger,
  unit_price: positiveInteger.optional(),
});

export const placeMarketSellOrderSchema = z.strictObject({
  ...change,
  source: marketSourceSchema,
  ...sellStack.partial().shape,
  instant: z.literal(true).optional(),
  items: z.array(sellStack).min(1).optional(),
});

export const placeMarketBuyOrderSchema = z
  .object({
    ...change,
    item_id: itemId,
    quality: itemQualitySchema,
    quantity: positiveInteger,
    unit_price: positiveInteger,
  })
  .strict();

export const cancelMarketOrderSchema = z
  .object({ ...change, order_id: positiveInteger })
  .strict();

export const claimMarketOrderSchema = cancelMarketOrderSchema;
export const createMarketListingSchema = z
  .object({
    ...change,
    instance_id: instanceIdSchema,
    price: positiveInteger,
    source: marketSourceSchema,
  })
  .strict();

export const buyMarketListingSchema = z
  .object({
    ...change,
    listing_id: positiveInteger,
    max_price: positiveInteger,
    minimum_durability: z.number().int().nonnegative().optional(),
  })
  .strict();

export const cancelMarketListingSchema = z
  .object({ ...change, listing_id: positiveInteger })
  .strict();

export const claimMarketListingSchema = cancelMarketListingSchema;

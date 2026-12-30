import { z } from 'zod';
import { clanRoleSchema, clanTagSchema } from './clan.js';
import {
  characterIdSchema,
  characterTarget,
  instanceIdSchema,
  itemIdSchema,
  itemQualitySchema,
  uuidSchema,
} from './ids.js';
import { locationIdSchema } from './movement.js';
import { storageTransferItemsSchema } from './storage.js';

// The great hall comes with the plot, so it is not a room to add.
export const clanHallRoomSchema = z.enum([
  'storage',
  'workshop',
  'dormitory',
  'infirmary',
  'dining_room',
  'manufactory',
  'trophy_room',
]);

export const clanHallMaterialSourceSchema = z.enum(['bag', 'storage']);

export const getClanHallSchema = z.object({ ...characterTarget }).strict();
export const getClanHallStorageSchema = getClanHallSchema;

export const getClanHallLogSchema = z
  .object({ ...characterTarget, cursor: z.number().int().min(1).optional() })
  .strict();

export const findClanHallsSchema = z
  .object({ ...characterTarget, location_id: locationIdSchema.optional() })
  .strict();

export const buyClanHallPlotSchema = getClanHallSchema;
export const moveClanHallSchema = z
  .object({ ...characterTarget, request_id: uuidSchema })
  .strict();

export const extendClanHallSchema = z
  .object({ ...characterTarget, room: clanHallRoomSchema })
  .strict();

// The server accepts only the level one above the room's current level.
export const renovateClanHallSchema = z
  .object({
    ...characterTarget,
    room: clanHallRoomSchema,
    level: z.number().int().min(2),
  })
  .strict();

// The server limits the entries, rejects a repeated item_id or instance_id,
// and requires items or instance_ids.
export const buildClanHallSchema = z
  .object({
    ...characterTarget,
    room: clanHallRoomSchema,
    source: clanHallMaterialSourceSchema,
    items: z
      .array(
        z
          .object({ item_id: itemIdSchema, quantity: z.number().int().min(1) })
          .strict(),
      )
      .min(1)
      .optional(),
    instance_ids: z
      .array(z.string().toLowerCase().pipe(instanceIdSchema))
      .min(1)
      .optional(),
    allow_quality: itemQualitySchema.optional(),
  })
  .strict();

export const enterClanHallSchema = z
  .object({ ...characterTarget, tag: clanTagSchema.optional() })
  .strict();

export const leaveClanHallSchema = getClanHallSchema;

export const depositClanGoldSchema = z
  .object({
    ...characterTarget,
    request_id: uuidSchema,
    gold: z.number().int().min(1),
  })
  .strict();

export const depositClanHallItemsSchema = z
  .object({
    ...characterTarget,
    request_id: uuidSchema,
    items: storageTransferItemsSchema,
  })
  .strict();

export const withdrawClanHallItemsSchema = depositClanHallItemsSchema;

// The server also limits a fee to 100,000 gold and the tier to the level of the
// infirmary, and requires at least one of them. null closes that room or station
// to visitors, and an omitted field stays as it is.
const clanHallFeeSchema = z.number().int().min(1).nullable().optional();

export const setClanHallPricesSchema = z
  .object({
    ...characterTarget,
    dormitory_fee: clanHallFeeSchema,
    furnace_fee: clanHallFeeSchema,
    forge_fee: clanHallFeeSchema,
    workshop_fee: clanHallFeeSchema,
    alchemy_fee: clanHallFeeSchema,
    infirmary_fee: clanHallFeeSchema,
    infirmary_member_fee: z.number().int().min(0).optional(),
    infirmary_tier: z.number().int().min(1).optional(),
  })
  .strict();

// The server also limits the slot to the level of the dining room, a set meal
// to two dishes and a fee to 100,000 gold, and requires at least one field
// besides slot. An omitted field stays as it is, and null visitor_fee stops
// serving visitors.
export const setClanHallMenuSchema = z
  .object({
    ...characterTarget,
    slot: z.number().int().min(1),
    dish_item_ids: z.array(itemIdSchema).min(2).optional(),
    member_fee: z.number().int().min(0).optional(),
    visitor_fee: clanHallFeeSchema,
  })
  .strict();

// The server also limits max_price to 100,000 gold.
export const eatSetMealSchema = z
  .object({
    ...characterTarget,
    slot: z.number().int().min(1),
    max_price: z.number().int().min(0),
  })
  .strict();

// The server also limits an order to 24 hours.
export const orderClanCraftSchema = z
  .object({
    ...characterTarget,
    request_id: uuidSchema,
    recipe_id: z.string().min(1),
    lots: z.number().int().min(1),
    allow_quality: itemQualitySchema.optional(),
  })
  .strict();

export const collectClanCraftSchema = getClanHallSchema;

export const clanHallSuppliedRoomSchema = z.enum(['manufactory', 'infirmary']);

// The server requires item_id for a room that takes several items.
export const supplyClanHallSchema = z
  .object({
    ...characterTarget,
    request_id: uuidSchema,
    room: clanHallSuppliedRoomSchema,
    item_id: itemIdSchema.optional(),
    quantity: z.number().int().min(1),
    source: clanHallMaterialSourceSchema,
  })
  .strict();

// The server also limits max_price to 100,000 gold.
export const registerAtInfirmarySchema = z
  .object({ ...characterTarget, max_price: z.number().int().min(0) })
  .strict();

export const cancelInfirmaryRegistrationSchema = getClanHallSchema;

// The server also limits the slot to the slots open at the trophy room level.
// null moves the displayed item into the shared storage.
export const setClanHallDisplaySchema = z
  .object({
    ...characterTarget,
    slot: z.number().int().min(1),
    instance_id: z.string().toLowerCase().pipe(instanceIdSchema).nullable(),
  })
  .strict();

export const getClanHallRecordOptionsSchema = getClanHallSchema;

// A record is a kind and its target, as get_clan_hall_record_options returns
// it; a dungeon floor adds its number. The server knows the kinds.
const clanHallRecordKeySchema = z
  .string()
  .regex(
    /^[a-z_]+:[a-z0-9_]+(:[0-9]+)?$/,
    'Use a record from get_clan_hall_record_options.',
  );

// The server also limits the slot to 5. null empties the slot.
export const setClanHallRecordSchema = z
  .object({
    ...characterTarget,
    slot: z.number().int().min(1),
    record: clanHallRecordKeySchema.nullable(),
  })
  .strict();

// The server requires at least one of them; an omitted field stays as it is.
export const setClanHallPermissionsSchema = z
  .object({
    ...characterTarget,
    withdraw_items: clanRoleSchema.optional(),
    order_craft: clanRoleSchema.optional(),
    spend_vault_gold: clanRoleSchema.optional(),
    set_prices: clanRoleSchema.optional(),
    edit_displays_and_records: clanRoleSchema.optional(),
    post_requests: clanRoleSchema.optional(),
    daily_vault_limit: z.number().int().min(0).optional(),
  })
  .strict();

export const getClanRequestsSchema = z
  .object({ ...characterTarget, cursor: z.number().int().min(1).optional() })
  .strict();

const requestNumberSchema = z.number().int().min(1);

// The server limits the instance IDs and rejects a repeated one, and requires
// either quantity or instance_ids.
export const deliverClanRequestSchema = z
  .object({
    ...characterTarget,
    request_number: requestNumberSchema,
    quantity: z.number().int().min(1).optional(),
    instance_ids: z
      .array(z.string().toLowerCase().pipe(instanceIdSchema))
      .min(1)
      .optional(),
    allow_quality: itemQualitySchema.optional(),
  })
  .strict();

export const clanRequestAudienceSchema = z.enum([
  'clan',
  'public',
  'character',
]);

// The server also limits closes_in_hours to 168, accepts boards only with
// audience public, and requires recipient_character_id with audience character
// and only then.
export const postClanRequestSchema = z
  .object({
    ...characterTarget,
    request_id: uuidSchema,
    item_id: itemIdSchema,
    quality: itemQualitySchema.optional(),
    quantity: z.number().int().min(1),
    unit_price: z.number().int().min(1),
    audience: clanRequestAudienceSchema,
    boards: z.array(locationIdSchema).optional(),
    recipient_character_id: characterIdSchema.optional(),
    closes_in_hours: z.number().int().min(1).optional(),
  })
  .strict();

export const cancelClanRequestSchema = z
  .object({ ...characterTarget, request_number: requestNumberSchema })
  .strict();

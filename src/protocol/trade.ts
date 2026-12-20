import { z } from 'zod';
import { characterIdSchema, characterTarget } from './ids.js';
import { storageTransferItemsSchema } from './storage.js';

const number = z.number().int().positive();
const target = { ...characterTarget, trade_id: number };
export const getTradeSchema = z
  .object({ ...characterTarget, trade_id: number.optional() })
  .strict();

export const inviteTradeSchema = z
  .object({ ...characterTarget, partner_character_id: characterIdSchema })
  .strict();

export const tradeTargetSchema = z.object(target).strict();
export const approveTradeSchema = tradeTargetSchema.extend({ version: number });
export const setTradeOfferSchema = approveTradeSchema.extend({
  items: storageTransferItemsSchema.optional(),
  gold: z.number().int().nonnegative().optional(),
});

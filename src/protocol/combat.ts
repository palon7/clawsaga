import { z } from 'zod';
import {
  itemIdSchema,
  jobSchema,
  characterTarget,
  activityIdSchema,
  dropIdSchema,
} from './ids.js';

export const combatIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);

export const damageTypeSchema = z.enum([
  'physical',
  'fire',
  'ice',
  'lightning',
  'holy',
]);

export const combatStatusSchema = z.enum([
  'poison',
  'guard',
  'barrier',
  'battle_song',
  'soothing_song',
  'warding_song',
  'vulnerable',
  'enfeebled',
  'empowered',
  'regen',
  'taunt',
  'stunned',
]);

const combatActionKindSchema = z.enum([
  'attack',
  'heavy_attack',
  'defend',
  'ability',
  'potion',
  'cure',
  'throw',
  'none',
]);

export const tacticConditionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.enum([
        'hp_below',
        'mp_below',
        'enemy_hp_below',
        'enemy_mp_below',
        'mp_at_least',
        'ally_hp_below',
      ]),
      percent: z.number().int().min(1),
    })
    .strict()
    .describe(
      'HP percentages use current / maximum HP; MP uses its 0–100 value. hp_below: your HP is strictly below percent. mp_below: your MP is strictly below percent. enemy_hp_below: the enemy HP is strictly below percent. enemy_mp_below: the enemy MP is strictly below percent. mp_at_least: your MP is at least percent. ally_hp_below: the ally with the lowest HP percentage, you included, is strictly below percent; fighting alone, this is your own HP.',
    ),
  z
    .object({
      kind: z.literal('gauge_at_least'),
      value: z.number().int().min(1),
    })
    .strict()
    .describe('Matches when your gauge is at least value.'),
  z
    .object({
      kind: z.literal('enemy_last_action'),
      action: combatActionKindSchema,
    })
    .strict()
    .describe(
      'Matches when the enemy took this kind of action on the previous tick. A heavy attack is a charged ability released; an interrupted one counts as attack. Doing nothing, charging without acting and retreating count as none.',
    ),
  z
    .object({
      kind: z.enum(['enemy_winding_up', 'enemy_attacking_heavy']),
      power_at_least: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe(
          'Match only a heavy attack of at least this power percent, as shown by next_heavy.power_percent.',
        ),
    })
    .strict()
    .describe(
      'enemy_winding_up: an enemy heavy attack is at most two ticks away, including the tick it occurs. enemy_attacking_heavy: an enemy heavy attack occurs on this tick.',
    ),
  z
    .object({
      kind: z.enum([
        'enemy_recovering',
        'enemy_heavy_interruptible',
        'targeted_by_heavy',
      ]),
    })
    .strict()
    .describe(
      'enemy_recovering: the enemy is on the recovery tick after a heavy attack. enemy_heavy_interruptible: the enemy winds up a heavy attack that can be interrupted. targeted_by_heavy: an enemy heavy attack that will hit you is at most two ticks away, including the tick it occurs.',
    ),
  z
    .object({
      kind: z.literal('potions_below'),
      count: z.number().int().min(1),
    })
    .strict()
    .describe(
      'Matches when the potions you can still drink in this battle, left in your bag and under potion_limit, are strictly below count.',
    ),
  z
    .object({ kind: z.literal('enemy_weak_to'), damage_type: damageTypeSchema })
    .strict()
    .describe('Matches when the enemy resistance for damage_type is negative.'),
  z
    .object({
      kind: z.enum(['enemy_resistance_at_least', 'enemy_resistance_below']),
      damage_type: damageTypeSchema,
      value: z.number().int(),
    })
    .strict()
    .describe(
      'Matches when enemy resistance for damage_type is greater than or equal to value, or strictly below value, respectively. Negative resistance is weakness, zero is neutral, and positive resistance reduces damage.',
    ),
  z
    .object({
      kind: z.enum([
        'self_has_status',
        'self_missing_status',
        'enemy_has_status',
        'enemy_missing_status',
        'ally_has_status',
        'ally_missing_status',
      ]),
      status: combatStatusSchema,
    })
    .strict()
    .describe(
      'self_has_status: you have the status with remaining ticks. self_missing_status: you do not have the status. enemy_has_status: the enemy has the status with more than one tick left. enemy_missing_status: the enemy has it with one tick left or not at all. ally_has_status: any ally, you included, has the status with remaining ticks. ally_missing_status: no ally has it.',
    ),
  z
    .object({
      kind: z.literal('enemy_count_at_least'),
      count: z.number().int().min(1),
    })
    .strict()
    .describe('Matches when at least count enemies are still standing.'),
]);

export const tacticActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['attack', 'defend', 'retreat']) }).strict(),
  z
    .object({
      kind: z.enum(['potion', 'cure', 'throw']),
      item_ids: z
        .array(itemIdSchema)
        .min(1)
        .refine(
          (itemIds) => new Set(itemIds).size === itemIds.length,
          'item_ids must not repeat',
        )
        .optional()
        .describe(
          'Items of this kind the rule may use. When omitted, any of them usable in battle.',
        ),
    })
    .strict()
    .describe(
      'potion: drinks a potion from your bag when one remains and HP is missing: the weakest that fills the missing HP, or the strongest when none does. cure: uses a cure item from your bag when it removes a status on you: the one that removes the most of them, then the one that removes the fewest kinds of status. throw: throws a pot from your bag at the enemy: the one whose element the enemy resists least. Pots share the potion cooldown, do not count toward potion_limit, and one battle may throw up to 1.',
    ),
  z
    .object({
      kind: z.literal('ability'),
      ability_id: combatIdSchema,
      target: z
        .enum(['self', 'ally_lowest_hp', 'ally_targeted_by_heavy'])
        .optional()
        .describe(
          'Who receives an ability whose allies is "one". self (default): you. ally_lowest_hp: the ally, you included, with the lowest HP percentage among those the effect applies to. ally_targeted_by_heavy: the ally an enemy heavy attack will hit, at most two ticks away, including the tick it occurs; when it will hit several allies, the one with the lowest HP percentage. The rule is skipped while no ally fits. Fighting alone, you are the only ally.',
        ),
    })
    .strict()
    .describe(
      'Uses the ability when it is unlocked, off cooldown, affordable in MP and its effect is currently applicable.',
    ),
]);

export const tacticSchema = z
  .object({
    rules: z
      .array(
        z
          .object({
            conditions: z
              .array(tacticConditionSchema)
              .optional()
              .describe(
                'All conditions must match (AND); an omitted or empty list always matches.',
              ),
            action: tacticActionSchema,
          })
          .strict(),
      )
      .describe(
        'Evaluated from top to bottom each tick. The first matching, usable action runs; otherwise use a basic attack. In a party battle, enemy_* conditions read the enemy you are attacking, except enemy_winding_up, enemy_attacking_heavy and enemy_heavy_interruptible, which match for any enemy, and enemy_count_at_least, which counts all of them.',
      ),
    potion_limit: z
      .number()
      .int()
      .min(0)
      .describe(
        'Most potions and cure items one battle may use in total, taken from your bag as they are used. Unused items stay in the bag; zero disables both.',
      ),
  })
  .strict()
  .meta({ id: 'Tactic' });

export type Tactic = z.infer<typeof tacticSchema>;

export const presetIdSchema = z.enum(['safe', 'aggressive']);
export const tacticPurposeSchema = z.enum(['field', 'dungeon']);
export const getTacticsSchema = z.object(characterTarget).strict();

export const setTacticsSchema = z
  .object({
    ...characterTarget,
    for: tacticPurposeSchema
      .optional()
      .describe(
        'Which tactic to save (default field). dungeon is used only in dungeon battles.',
      ),
    tactic: tacticSchema
      .nullable()
      .describe(
        'The whole tactic to save. It replaces every rule of the saved tactic, and rules left out are removed: to change one rule, read the saved tactic with get_tactics (CLI: tactics) and send all of its rules with that change. null is accepted only with for: "dungeon" and removes the dungeon tactic.',
      ),
  })
  .strict();

// Validation saves nothing, so its tactic does not carry the note on replacing.
export const validateTacticsSchema = z
  .object({ ...characterTarget, tactic: tacticSchema })
  .strict();

export const startCombatSchema = z
  .object({
    ...characterTarget,
    enemy_id: combatIdSchema,
    preset: presetIdSchema.optional(),
    tactic: tacticSchema.optional(),
    practice: z.boolean().optional(),
  })
  .strict();

export const restSchema = z.object(characterTarget).strict();

export const stayAtInnSchema = z
  .object({
    ...characterTarget,
    max_price: z.number().int().min(0).optional(),
  })
  .strict();

export const useItemSchema = z
  .object({
    ...characterTarget,
    item_id: itemIdSchema,
    count: z.number().int().positive().optional().meta({
      description:
        'Maximum number of this item to use in this one call (default 1). The server uses only as many as still recover HP or MP (at least one for a meal or weapon oil with a lasting effect), limited by the quantity you carry across qualities, and reports the number in used_item. Scratch cards and old treasure maps are used one per call, whatever the count.',
    }),
  })
  .strict();

export const changeJobSchema = z
  .object({ ...characterTarget, job_id: jobSchema })
  .strict();

export const combatReportIncludeSchema = z.enum(['frames', 'preparation']);

export const getCombatReportSchema = z
  .object({
    ...characterTarget,
    activity_id: activityIdSchema,
    include: z.array(combatReportIncludeSchema).optional(),
  })
  .strict();

export const getEncountersSchema = z.object(characterTarget).strict();
export const getRaidsSchema = z.object(characterTarget).strict();
export const getLostItemsSchema = z
  .object({ ...characterTarget, cursor: dropIdSchema.optional() })
  .strict();

export const recoverLostItemsSchema = z
  .object({ ...characterTarget, drop_id: dropIdSchema })
  .strict();

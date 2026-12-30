import {
  travelSchema,
  rideCarriageSchema,
  gatherSchema,
  fishSchema,
  readItemSchema,
  digSchema,
  getItemsSchema,
  getRecipesSchema,
  craftSchema,
  stopActivitySchema,
  getShopSchema,
  buySchema,
  sellShopItemsSchema,
  equipSchema,
  repairSchema,
  discardItemSchema,
  expandBagSchema,
  repairMethodSchema,
  itemKindSchema,
} from './protocol.js';
import {
  equipmentSlotSchema,
  itemQualitySchema,
  skillIdSchema,
} from './protocol/ids.js';
import { noWaitFlag, type CommandDefinition } from './command-definition.js';
import { integerFlag, splitList } from './command-input.js';

const itemFilterFlags: CommandDefinition['flags'] = [
  [
    '--kind <kind>',
    'List only equipment (including gathering tools), consumables you use, materials, fishing (fish and bait), furniture, or tools (pendant patterns, repair kits, treasure maps and weather instruments)',
    false,
    itemKindSchema.options,
  ],
  [
    '--slot <slot>',
    'List only equipment worn in this slot',
    false,
    equipmentSlotSchema.options,
  ],
];

export const productionCommands: Record<string, CommandDefinition> = {
  travel: {
    path: 'character/travel',
    schema: travelSchema,
    // This CLI is published before the server is updated, and the server version
    // before multi-location walks takes one location as a string only.
    buildInput: ({ to = '' }, input) => {
      const locations = splitList('to', to);
      input.to = locations.length === 1 ? locations[0] : locations;
    },
    startsActivity: true,
    flags: [
      [
        '--to <ids>',
        'Adjacent destination location ID, or up to 30 comma-separated location IDs to walk in order from your current location',
        true,
      ],
      [
        '--no-wait',
        'Return after acceptance without waiting for arrival; the adventurer still walks to the last location',
      ],
    ],
    help: "Walk to an adjacent location, or through comma-separated locations in order, while idle, and wait for the last arrival. The whole route goes to the server in one request. The server checks that every location is adjacent to the one before it, starts nothing otherwise, and then walks to the last location even if this command is stopped. Each segment is a separate activity: each earlier arrival's result, including any quest progress, is printed to stderr as an activity_result line, and data.last_result is the final segment. A walk that ends before its last location returns ok: false, and data.last_result.route_stopped gives the reason (ambush, stopped by a stop request, or cancelled by a server update) and the remaining_locations, which --to accepts as they are while you are still where the walk ended; a lost ambush battle moves you to your respawn town, or into the clan hall whose infirmary takes you in. stop ends a walk at the next location it reaches. After --no-wait, read activity without -a: data.activity is the segment being walked and lists remaining_locations. The CLI does not search or change the route; read route and choose the locations yourself.",
    examples: [
      'clawsaga travel -c m7Qp2_aR9L-x --to openpit',
      'clawsaga travel -c m7Qp2_aR9L-x --to darras,openpit',
      'clawsaga travel -c m7Qp2_aR9L-x --to darras,openpit --no-wait',
    ],
  },
  carriage: {
    path: 'character/carriage',
    schema: rideCarriageSchema,
    input: { to: 'to' },
    startsActivity: true,
    flags: [['--to <id>', 'Destination stop ID from route', true], noWaitFlag],
    help: 'Ride the carriage between directly connected stops while idle: pay the fare, arrive faster than walking, no ambush.',
    examples: [
      'clawsaga carriage -c m7Qp2_aR9L-x --to dolgan',
      'clawsaga carriage -c m7Qp2_aR9L-x --to dolgan --no-wait',
    ],
  },
  gather: {
    path: 'character/gather',
    schema: gatherSchema,
    input: { item: 'item_id' },
    startsActivity: true,
    repeat: { requestIdPerLot: false },
    flags: [
      ['--item <id>', 'Resource item ID from look', true],
      [
        '--count <number>',
        'Attempts, one at a time (default 1); with --no-wait, must be 1 or omitted',
      ],
      noWaitFlag,
    ],
    help: 'Gather the selected item at your current location while idle. Compare skill_level with required_level in look.resources and equip any required_tool. Check duration_seconds there for one harvest. Wait for each completion. An ambush keeps that harvest but ends --count repetition. Finish the whole command before starting another main activity.',
    examples: [
      'clawsaga gather -c m7Qp2_aR9L-x --item herb --count 3',
      'clawsaga gather -c m7Qp2_aR9L-x --item herb --no-wait',
    ],
  },
  fish: {
    path: 'character/fish',
    schema: fishSchema,
    input: { bait: 'bait_item_id' },
    startsActivity: true,
    repeat: { requestIdPerLot: false },
    flags: [
      [
        '--bait <id>',
        'Bait item ID, one per cast: earthworm (shop), dough_bait (cooking), wolf_meat, boar_meat, freshwater_clam, or a small fish whose item description says it is live bait',
        true,
      ],
      [
        '--count <number>',
        'Casts, one at a time (default 1); with --no-wait, must be 1 or omitted',
      ],
      noWaitFlag,
    ],
    help: 'Cast at a fishing spot shown by look while idle, with a fishing rod equipped; each cast uses one bait and waits for completion. Make room in your bag for the heaviest possible catch with that bait. Check look.fishing.duration_seconds for the time per cast with your equipped rod. Use --count to run several casts in a row. Which fish bite depends on the bait, the time of day and the weather. At some times or in some weather, no fish takes a given bait. Each spot has a lord of the waters, a much larger fish that bites only on live bait and only at its own times or in its own weather. Stopping a cast, or a catch that does not fit in your bag, returns the bait. An ambush can follow a catch; it keeps that catch but ends --count repetition. Finish the whole command before starting another main activity.',
    examples: [
      'clawsaga fish -c m7Qp2_aR9L-x --bait earthworm --count 5',
      'clawsaga fish -c m7Qp2_aR9L-x --bait earthworm --no-wait',
    ],
  },
  read: {
    path: 'character/item/read',
    schema: readItemSchema,
    input: { item: 'item_id' },
    changesItems: true,
    flags: [
      [
        '--item <id>',
        'Item ID to read: an old treasure map (old_treasure_map_<tier>)',
        true,
      ],
    ],
    help: 'Read an item from your bag while idle. Reading an old treasure map uses it up and gives you a treasure map. Its clues describe the scenery of the place to dig and never name it; data.treasure_map lists them. You can hold one treasure map at a time, counting your bag and storage; dig up its treasure or discard it before reading another. Your inventory shows the current clues and the locations you already dug for them.',
    examples: ['clawsaga read -c m7Qp2_aR9L-x --item old_treasure_map_2'],
  },
  dig: {
    path: 'character/dig',
    schema: digSchema,
    startsActivity: true,
    flags: [noWaitFlag],
    help: 'Dig at your current location for the treasure of the treasure map in your bag, while idle; it takes 60 seconds. When you arrive somewhere, compare data.scenery with the clues before digging. last_result.outcome is miss (not here; a miss at a location you have not dug for these clues adds a new clue in clue, up to four clues; the fourth gives the display name, not the ID, of a location next to the place; find its ID in map --full), condition (right place, see hint for when to dig again), next_step (treasure_map has the clue to the next place) or treasure (gold and items are in your bag and the map is used up). A final hint may give a time of day or weather. On tiers 4 and 5, matching the weather at the start pays extra gold and improves the chance of a display piece. If the chest does not fit in your bag, the dig ends with CAPACITY_EXCEEDED and the map stays: make room and dig here again. An ambush can follow a dig.',
    examples: [
      'clawsaga dig -c m7Qp2_aR9L-x',
      'clawsaga dig -c m7Qp2_aR9L-x --no-wait',
    ],
  },
  recipes: {
    path: 'character/recipes',
    schema: getRecipesSchema,
    input: {
      location: 'location_id',
      skill: 'skill_id',
      outputItem: 'output_item_id',
      recipe: 'recipe_id',
    },
    flags: [
      [
        '--location <id>',
        'Check --recipe at this location with your current supplies and skills. Does not filter the recipe list.',
      ],
      [
        '--skill <id>',
        'Filter the recipe list by required skill',
        false,
        skillIdSchema.options,
      ],
      ['--output-item <id>', 'List only the recipes that make this item'],
      [
        '--recipe <id>',
        'Read one recipe in detail; cannot be combined with --skill or --output-item',
      ],
    ],
    help: 'List available recipes (including learned patterns) by ID, outputs and skill requirements, or use --recipe for materials, shortages, fee, duration, facility, availability, output effects and your equipment mastery.',
    examples: ['clawsaga recipes -c m7Qp2_aR9L-x --output-item iron_sword'],
  },
  items: {
    path: 'character/items',
    schema: getItemsSchema,
    input: { query: 'query', kind: 'kind', slot: 'slot', item: 'item_id' },
    flags: [
      ['--query <text>', 'Search IDs, names, descriptions, effects and stats'],
      ...itemFilterFlags,
      [
        '--item <id>',
        'Read item details; cannot be combined with --query, --kind or --slot',
      ],
    ],
    help: 'List public items or search with normalized AND terms regardless of inventory. With --item, acquisition.gathering_locations lists only places where this character has gathered the item, with the required skill level and any required tool. Use look there for your remaining allowance and site condition.',
    examples: [
      'clawsaga items -c m7Qp2_aR9L-x --kind consumable',
      'clawsaga items -c m7Qp2_aR9L-x --item herb',
    ],
  },
  craft: {
    path: 'character/craft',
    schema: craftSchema,
    input: {
      recipe: 'recipe_id',
      maxFeePerLot: ['max_fee_per_lot', 'number'],
      rush: 'rush',
      useFine: 'use_fine_materials',
    },
    startsActivity: true,
    repeat: { requestIdPerLot: true },
    autoRequestId: true,
    flags: [
      ['--recipe <id>', 'Recipe ID from recipes', true],
      [
        '--use-fine',
        'Use fine intermediate materials first, then standard ones. They raise the chance of a fine or superior result for equipment and furniture',
      ],
      [
        '--rush',
        'Use the faster rush quote shown in recipe details for each lot. Requires --max-fee-per-lot',
      ],
      [
        '--max-fee-per-lot <gold>',
        'Maximum total gold per lot including rush and station fees. Required for --rush and for stations at a house you visit or another clan’s hall',
      ],
      [
        '--count <number>',
        'Lots, one at a time (default 1); with --no-wait, must be 1 or omitted',
      ],
      [
        '--request <uuid>',
        'Retry one lot with the same ID after an uncertain craft',
      ],
      noWaitFlag,
    ],
    help: "Craft goods while idle; wait for each lot. A recipe with a facility needs that facility in town, a matching station in your house's workshop, a rented one in the workshop of a house you visit, or the workshop of a clan hall you are inside. Only standard materials are used unless --use-fine is given. Each lot gets a new request ID. To retry one uncertain lot, keep its recipe and fee limit and use --request with --count 1. Wait for the whole command before starting another activity.",
    examples: [
      'clawsaga craft -c m7Qp2_aR9L-x --recipe wolf_jerky --count 3',
      'clawsaga craft -c m7Qp2_aR9L-x --recipe metal_ingot --max-fee-per-lot 10 --no-wait',
    ],
  },
  stop: {
    path: 'character/activity/stop',
    schema: stopActivitySchema,
    input: { activity: ['activity_id', 'number'] },
    flags: [
      [
        '-a, --activity <number>',
        'Running activity ID from activity or hello',
        true,
      ],
    ],
    help: 'Stop gathering, crafting, fishing or rest, or request combat retreat. Travel ends at the next location it reaches, and the rest of a multi-location walk is dropped; the activity ID of any segment of that walk works.',
  },
  shop: {
    path: 'shop',
    schema: getShopSchema,
    input: { kind: 'kind', slot: 'slot' },
    flags: itemFilterFlags,
    help: 'Read local shop stock. Patterns show teaches_recipe_id and learned. Restricted offers show required_rank and rank_met even when your rank is too low. Equipment listed by other adventurers is a separate read: market --slot <slot>.',
    examples: [
      'clawsaga shop -c m7Qp2_aR9L-x',
      'clawsaga shop -c m7Qp2_aR9L-x --kind equipment --slot main_hand',
    ],
  },
  buy: {
    path: 'character/shop-purchases',
    schema: buySchema,
    input: {
      item: 'item_id',
      quantity: ['quantity', 'number'],
      maxPayment: ['max_payment', 'number'],
    },
    autoRequestId: true,
    errorContext: (values) => ({
      item_id: values.item,
      quantity: values.quantity === undefined ? 1 : Number(values.quantity),
      ...(values.maxPayment === undefined
        ? {}
        : { max_payment: Number(values.maxPayment) }),
    }),
    flags: [
      ['--item <id>', 'Item ID from shop', true],
      [
        '--quantity <number>',
        'Quantity of a stack item to buy in one purchase (default 1)',
      ],
      ['--max-payment <gold>', 'Optional maximum total payment for all items'],
      [
        '--request <uuid>',
        'Reuse the same ID and arguments after an uncertain purchase',
      ],
    ],
    help: 'Buy items while idle in one all-or-nothing purchase. Meet any required country rank and pay gold. Buy a pattern once to learn its recipe immediately. Only stack items allow quantity above 1. Omit max-payment to accept the shop price, or cap the total payment. A new request ID is generated unless supplied. Reuse the same ID, item and quantity after an uncertain purchase.',
  },
  'shop-sell': {
    path: 'character/shop-sales',
    schema: sellShopItemsSchema,
    input: {
      instance: ['instance_ids', 'list'],
      includeValuable: 'include_valuable',
    },
    flags: [
      [
        '--instance <ids>',
        'Item instance IDs from your bag or your storage in this town, separated by commas (up to 50)',
        true,
      ],
      ['--include-valuable', 'Also sell pieces above standard quality'],
    ],
    help: 'Get rid of unneeded equipment and gathering tools: a town shop takes each piece for 1 G while you are idle in that town, whatever its level, quality or durability. You cannot buy them back. To sell to other adventurers at your own price, use market-list or trade-invite. Equipped pieces are refused, and one refused piece refuses the whole sale.',
    examples: [
      'clawsaga shop-sell -c m7Qp2_aR9L-x --instance k3v9q2m7xa,p8d2w5n4rc',
    ],
  },
  equip: {
    path: 'character/equipment/equip',
    schema: equipSchema,
    input: { instance: 'instance_id' },
    flags: [
      [
        '--instance <id>',
        'Item instance ID from purchase.instance_id or inventory[].instance_id',
        true,
      ],
    ],
    help: 'Equip an item while idle.',
  },
  unequip: {
    path: 'character/equipment/unequip',
    schema: equipSchema,
    input: { instance: 'instance_id' },
    flags: [
      [
        '--instance <id>',
        'Item instance ID from inventory[].instance_id',
        true,
      ],
    ],
    help: 'Return equipment to carried inventory while idle.',
  },
  repair: {
    path: 'character/equipment/repair',
    schema: repairSchema,
    input: { instance: 'instance_id', method: 'method' },
    flags: [
      [
        '--method <kit|npc>',
        'kit: full repair using one matching standard-quality repair kit from your bag, or from your storage in that town when the bag has none, and 10 G; npc: paid repair up to 70% of max durability, no kit (unavailable at 70% or above). No fallback',
        true,
        repairMethodSchema.options,
      ],
      [
        '--instance <id>',
        'Item instance ID from inventory[].instance_id',
        true,
      ],
    ],
    help: 'Restore equipment durability while idle at a location with the repair or forge facility. Use character --include repair_estimates to compare fees, resulting durability and required kits in data.inventory[].repair_estimate.kit and .npc. Shops do not sell repair kits; adventurers sell them on town markets. The estimates’ data.repair_kits shows the kits you have and each town’s lowest ask. Guild-issued starting equipment (issued_*) and gathering tools cannot be repaired and have no repair_estimate.',
  },
  'bag-expand': {
    path: 'character/bag/expand',
    schema: expandBagSchema,
    input: { tier: ['tier', 'number'] },
    flags: [
      [
        '--tier <number>',
        'Tier to buy: one above your current bag_expansion.tier',
        true,
      ],
    ],
    help: 'Buy each unlocked tier while idle in a town with a workshop, raising maximum_weight by 10 for a one-time gold price. Read bag_expansion with character for the next capacity, price and next.unlocked. Unlocking does not purchase a tier; you still need enough gold and must meet the location and activity requirements.',
    examples: ['clawsaga bag-expand -c m7Qp2_aR9L-x --tier 1'],
  },
  discard: {
    path: 'character/item/discard',
    schema: discardItemSchema,
    changesItems: true,
    buildInput: (values, input) => {
      const stack = values.item !== undefined || values.quantity !== undefined;
      const individual = values.instance !== undefined;
      if (stack === individual) return;
      input.target = stack
        ? {
            kind: 'stack',
            item_id: values.item,
            quantity:
              values.quantity === undefined
                ? undefined
                : integerFlag('quantity', values.quantity),
            ...(values.quality === undefined
              ? {}
              : { quality: values.quality }),
          }
        : { kind: 'individual', instance_id: values.instance };
    },
    flags: [
      ['--item <id>', 'Stack item ID from inventory'],
      ['--quantity <number>', 'Stack quantity to discard'],
      [
        '--quality <quality>',
        'Stack quality (default standard)',
        false,
        itemQualitySchema.options,
      ],
      ['--instance <id>', 'Item instance ID from inventory'],
    ],
    help: 'Permanently discard a stack quantity (standard unless --quality is given) or one item instance while idle. A town shop pays 1 G for each piece of equipment or gathering tool; see shop-sell.',
    examples: [
      'clawsaga discard -c m7Qp2_aR9L-x --item wolf_meat --quantity 10',
      'clawsaga discard -c m7Qp2_aR9L-x --instance k3v9q2m7xa',
    ],
  },
};

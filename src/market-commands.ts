import {
  getMarketSchema,
  getMyMarketSchema,
  placeMarketSellOrderSchema,
  placeMarketBuyOrderSchema,
  cancelMarketOrderSchema,
  claimMarketOrderSchema,
  createMarketListingSchema,
  buyMarketListingSchema,
  cancelMarketListingSchema,
  claimMarketListingSchema,
  marketSectionSchema,
  marketSourceSchema,
} from './protocol.js';
import { equipmentSlotSchema, itemQualitySchema } from './protocol/ids.js';
import { requestFlag, type CommandDefinition } from './command-definition.js';
import type { Values } from './command-input.js';
import { addItemTargets } from './storage-commands.js';
import { invalidArguments } from './errors.js';

const qualityChoices = itemQualitySchema.options;
const sourceChoices = marketSourceSchema.options;

function sellInput(values: Values, input: Record<string, unknown>) {
  if (values.instant) input.source ??= 'carried';
  if (values.items !== undefined) {
    if (
      !values.instant ||
      values.item ||
      values.quantity ||
      values.quality ||
      values.unitPrice
    ) {
      throw invalidArguments(
        ['items'],
        'Use --items with --instant and put all stack fields in the array.',
      );
    }

    addItemTargets(values, input);

    return;
  }

  if (
    !values.item ||
    !values.quantity ||
    (!values.instant &&
      (!values.quality || !values.unitPrice || !values.source))
  ) {
    throw invalidArguments(
      ['item', 'quantity'],
      'Give --item and --quantity. Listing also requires --quality, --unit-price and --source.',
    );
  }
}

function marketWriteContext(values: Values) {
  return {
    ...(values.order === undefined ? {} : { order_id: Number(values.order) }),
    ...(values.listing === undefined
      ? {}
      : { listing_id: Number(values.listing) }),
  };
}

// Market writes take a request ID so a repeated request returns the accepted
// result instead of ordering, listing or cancelling again.
export const marketCommands: Record<string, CommandDefinition> = {
  market: {
    path: 'character/market',
    schema: getMarketSchema,
    input: {
      town: 'town_id',
      item: 'item_id',
      itemIds: ['item_ids', 'list'],
      slot: 'slot',
      full: 'full',
      quality: 'quality',
      levels: ['levels', 'number'],
      cursor: ['cursor', 'number'],
      maxPrice: ['max_price', 'number'],
      minDurability: ['minimum_durability', 'number'],
    },
    flags: [
      [
        '--town <id>',
        'Market town location ID; omit it with --slot or --item-ids to read every market town',
      ],
      [
        '--full',
        'Use the original overview format with named objects in data.market.items (20 per page)',
      ],
      [
        '--item-ids <ids>',
        'Filter either overview by 1–20 comma-separated item IDs, all active qualities; without --town, read these items in every market town',
      ],
      [
        '--slot <slot>',
        'Search listed equipment for this slot that your current job and level can wear, strongest first; without --town, search every market town',
        false,
        equipmentSlotSchema.options,
      ],
      ['--item <id>', 'Optional item ID for board detail'],
      [
        '--quality <quality>',
        'Stack board quality (default standard), or a filter for individual listings and --slot',
        false,
        qualityChoices,
      ],
      [
        '--levels <number>',
        'Price levels returned per side; limits and defaults are set by the server',
      ],
      [
        '--cursor <number>',
        'next_cursor from a previous overview, listings or --slot read',
      ],
      ['--max-price <gold>', 'Only listings at or below this price'],
      [
        '--min-durability <number>',
        'Only listings at or above this durability',
      ],
    ],
    help: 'Read one market with --town, or the same items in every market town with --item-ids and no --town. Your own orders and listings are in my-market. To look for equipment to wear, use --slot: each row gives the cheapest matching listing of an item and quality in a town with its listing_id, stats, durability [current, maximum] and price, 20 per page; your own listings are left out. --max-price, --min-durability and --quality narrow it. data.market.rows follows columns order (50 per page with --town). To buy now, read the ask. To sell now, read the bid. Each is [unit price, quantity] or null. With --item-ids and no --town, each row begins with town_id, rows are ordered by item, quality, then town, all rows come in one result, and no other option applies. For scripts reading data.market.items, add --full. Both overviews show active items by quality. includes_own marks rows with your open orders or listings. last_price and last_traded_at give the price and time of the latest trade on that stack board. For detail use --item without --full or --item-ids to read a stack board including last_traded_at even with no open orders, or individual listings.',
    examples: [
      'clawsaga market -c m7Qp2_aR9L-x --town corvent --item-ids ore,fuel',
      'clawsaga market -c m7Qp2_aR9L-x --item-ids ore,fuel',
      'clawsaga market -c m7Qp2_aR9L-x --slot main_hand --max-price 2000',
      'clawsaga market -c m7Qp2_aR9L-x --town corvent --full',
      'clawsaga market -c m7Qp2_aR9L-x --town corvent --item ore --quality standard',
    ],
  },
  'my-market': {
    path: 'character/market/mine',
    schema: getMyMarketSchema,
    input: { section: 'section', cursor: ['cursor', 'number'] },
    flags: [
      [
        '--section <section>',
        'Read only this section; required with --cursor',
        false,
        marketSectionSchema.options,
      ],
      ['--cursor <number>', "That section's next_cursor from a previous read"],
    ],
    help: 'Read your orders, listings and trades across every market town from anywhere, newest first, one page per section. Orders and listings include held items awaiting receipt or return.',
    examples: [
      'clawsaga my-market -c m7Qp2_aR9L-x',
      'clawsaga my-market -c m7Qp2_aR9L-x --section orders --cursor 41',
    ],
  },
  'market-sell': {
    path: 'character/market/orders/sell',
    schema: placeMarketSellOrderSchema,
    buildInput: sellInput,
    input: {
      instant: 'instant',
      item: 'item_id',
      quality: 'quality',
      quantity: ['quantity', 'number'],
      unitPrice: ['unit_price', 'number'],
      source: 'source',
    },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--instant', 'Sell to existing bids only and keep unsold items'],
      [
        '--items <json>',
        'With --instant, up to 20 stacks with item_id, quantity and optional quality and unit_price',
      ],
      ['--item <id>', 'Item ID for a single stack'],
      [
        '--quality <quality>',
        'Stack quality (default standard for --instant)',
        false,
        qualityChoices,
      ],
      ['--quantity <number>', 'Quantity for a single stack'],
      [
        '--unit-price <gold>',
        'Minimum price per unit (default 1 for --instant)',
      ],
      [
        '--source <source>',
        'Take all stacks from carried or storage. Required without --instant; defaults to carried with --instant.',
        false,
        sourceChoices,
      ],
      requestFlag,
    ],
    help: 'Sell while idle in a market town. Without --instant, you must specify --item, --quantity, --quality, --unit-price and --source. Any unfilled quantity is listed. With --instant, give --item and --quantity or --items to sell only to existing bids, skipping your own. A sale fee applies to each fill. A request ID is generated unless supplied.',
    examples: [
      'clawsaga market-sell -c m7Qp2_aR9L-x --item ore --quality standard --quantity 10 --unit-price 5 --source storage',
      'clawsaga market-sell -c m7Qp2_aR9L-x --instant --item ore --quantity 10',
      'clawsaga market-sell -c m7Qp2_aR9L-x --instant --items \'[{"item_id":"ore","quantity":10,"unit_price":5},{"item_id":"fuel","quantity":3}]\'',
    ],
  },
  'market-buy': {
    path: 'character/market/orders/buy',
    schema: placeMarketBuyOrderSchema,
    input: {
      item: 'item_id',
      quality: 'quality',
      quantity: ['quantity', 'number'],
      unitPrice: ['unit_price', 'number'],
    },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--item <id>', 'Item ID to bid for', true],
      ['--quality <quality>', 'Stack quality', true, qualityChoices],
      ['--quantity <number>', 'Stack quantity to bid for', true],
      ['--unit-price <gold>', 'Bid price per unit', true],
      requestFlag,
    ],
    help: 'Bid for a quantity stack on the item and quality board while idle in a market town. Filled goods move into your storage in that town, not your bag, as far as they fit (withdraw them with withdraw); the rest stays in market custody to claim. An order that would cross your own open order is rejected. The bid reserves gold for the resting quantity, and the listing fee applies only to the quantity left resting after immediate matching. A request ID is generated unless supplied.',
    examples: [
      'clawsaga market-buy -c m7Qp2_aR9L-x --item ore --quality standard --quantity 10 --unit-price 5',
    ],
  },
  'market-order-cancel': {
    path: 'character/market/orders/cancel',
    schema: cancelMarketOrderSchema,
    input: { order: ['order_id', 'number'] },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--order <number>', 'Numeric order ID from my-market', true],
      requestFlag,
    ],
    help: 'Cancel one of your own orders from anywhere. Unused buy gold returns to your balance up to its limit; any excess remains claimable later. Resting sell goods move into your storage in the order town as far as they fit; the rest stays in market custody to claim. A request ID is generated unless supplied.',
    examples: ['clawsaga market-order-cancel -c m7Qp2_aR9L-x --order 12'],
  },
  'market-order-claim': {
    path: 'character/market/orders/claim',
    schema: claimMarketOrderSchema,
    input: { order: ['order_id', 'number'] },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--order <number>', 'Numeric order ID from my-market', true],
      requestFlag,
    ],
    help: 'Collect held items or leftover gold from one of your orders from anywhere. In my-market, pending: receive or pending: return marks held items. You can collect purchases even while the buy order is open. On a finished buy order, reserved_gold is a refund you can claim even without pending. Items move into your storage in the order town only as far as they fit, and gold only up to the balance limit; any remainder stays claimable. A request ID is generated unless supplied.',
    examples: ['clawsaga market-order-claim -c m7Qp2_aR9L-x --order 12'],
  },
  'market-list': {
    path: 'character/market/listings/create',
    schema: createMarketListingSchema,
    input: {
      instance: 'instance_id',
      price: ['price', 'number'],
      source: 'source',
    },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--instance <id>', 'Item instance ID from inventory', true],
      ['--price <gold>', 'Fixed price for the individual', true],
      [
        '--source <source>',
        'Take the individual from carried or storage',
        true,
        sourceChoices,
      ],
      requestFlag,
    ],
    help: 'List one transferable individual at a fixed price while idle in a market town. Equipment and gathering tools must be at full durability. A used pickaxe, hatchet or fishing rod cannot be repaired, so it cannot be listed, but it can be traded. Repair other damaged equipment with a kit first, or trade it as it is. The listing fee is charged at creation whether or not it sells, and the sale fee is taken from the price when it sells. A request ID is generated unless supplied.',
    examples: [
      'clawsaga market-list -c m7Qp2_aR9L-x --instance k3v9q2m7xa --price 100 --source carried',
    ],
  },
  'market-purchase': {
    path: 'character/market/listings/buy',
    schema: buyMarketListingSchema,
    input: {
      listing: ['listing_id', 'number'],
      maxPrice: ['max_price', 'number'],
      minDurability: ['minimum_durability', 'number'],
    },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--listing <number>', 'Numeric listing ID from market', true],
      ['--max-price <gold>', 'Highest price you accept', true],
      ['--min-durability <number>', 'Reject an individual in worse condition'],
      requestFlag,
    ],
    help: 'Buy a fixed-price listing while idle in a market town. The individual moves straight to your bag, which needs room for it. A request ID is generated unless supplied.',
    examples: [
      'clawsaga market-purchase -c m7Qp2_aR9L-x --listing 34 --max-price 120',
    ],
  },
  'market-listing-cancel': {
    path: 'character/market/listings/cancel',
    schema: cancelMarketListingSchema,
    input: { listing: ['listing_id', 'number'] },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--listing <number>', 'Numeric listing ID from my-market', true],
      requestFlag,
    ],
    help: 'Withdraw one of your own listings from anywhere. The individual moves into your storage in the listing town if it fits; otherwise it stays in market custody to claim. A request ID is generated unless supplied.',
    examples: ['clawsaga market-listing-cancel -c m7Qp2_aR9L-x --listing 34'],
  },
  'market-listing-claim': {
    path: 'character/market/listings/claim',
    schema: claimMarketListingSchema,
    input: { listing: ['listing_id', 'number'] },
    autoRequestId: true,
    errorContext: marketWriteContext,
    flags: [
      ['--listing <number>', 'Numeric listing ID from my-market', true],
      requestFlag,
    ],
    help: 'Collect the individual held for one of your finished listings from anywhere. It moves into your storage in the listing town only if it fits; otherwise it stays claimable. A request ID is generated unless supplied.',
    examples: ['clawsaga market-listing-claim -c m7Qp2_aR9L-x --listing 34'],
  },
};

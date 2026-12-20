import type { CommandDefinition, CommandFlag } from './command-definition.js';
import {
  approveTradeSchema,
  getTradeSchema,
  inviteTradeSchema,
  setTradeOfferSchema,
  tradeTargetSchema,
} from './protocol.js';
import { addItemTargets } from './storage-commands.js';
import { sendTrade } from './trade-wait.js';

const target = { id: ['trade_id', 'number'] } as const;
const reviewed = { ...target, offerVersion: ['version', 'number'] } as const;
const id: CommandFlag = ['--id <number>', 'Trade number', true];
const version: CommandFlag = [
  '--offer-version <number>',
  'Offer version you reviewed',
  true,
];

const cancellation =
  'From invitation until settlement, travel, combat, a dungeon run or sleep on either side cancels the trade immediately, even after one approval. Gathering, crafting, fishing, digging and rest keep it open.';

export const tradeCommands: Record<string, CommandDefinition> = {
  trade: {
    path: 'character/trade',
    schema: getTradeSchema,
    input: target,
    send: sendTrade,
    help:
      'List invitations or read one trade by number, including its final outcome. Accepting an invitation opens the trade without approving either offer. ' +
      cancellation +
      ' A rejected travel or combat request leaves the trade open. You cannot resume a canceled trade after the activity ends or you return to the same location. Start a new trade. An invitation expires after 30 minutes. Acceptance, an offer change or a new approval starts a fresh 30 minutes. Reads, waits and repeated identical actions never extend the deadline. If the final reply is lost, read the same trade number to check whether it settled.',
    flags: [
      ['--id <number>', 'Required to inspect or wait for a specific trade'],
      [
        '--wait',
        'Return on change, party chat or when you need to act. Wait once for up to 5 minutes including requests. On wait_timed_out you can wait again. On trade_deadline_reached read the same number to check for expired or a last-minute change. A wait timeout or stopping the CLI leaves the trade and approvals alone.',
      ],
      [
        '--after <number>',
        'Required with --wait. Pass the last seen `revision` with `--after` to catch changes that occurred before waiting began. An approval changes `revision` but leaves `version` unchanged.',
      ],
    ],
    examples: ['clawsaga trade -c m7Qp2_aR9L-x --id 42 --wait --after 7'],
  },
  'trade-invite': {
    path: 'character/trade/invite',
    schema: inviteTradeSchema,
    input: { to: 'partner_character_id' },
    help:
      'Invite a character at your location, even outside town. The partner must be awake and appear in `look --people`: acted within the last 5 minutes or busy with an activity. Neither of you may be travelling, in combat or in a dungeon. ' +
      cancellation,
    flags: [['--to <id>', 'Character ID', true]],
  },
  'trade-accept': {
    path: 'character/trade/accept',
    schema: tradeTargetSchema,
    input: target,
    help:
      'Accepting an invitation opens the trade without approving either offer. ' +
      cancellation,
    flags: [id],
  },
  'trade-offer': {
    path: 'character/trade/offer',
    schema: setTradeOfferSchema,
    input: { ...reviewed, gold: ['gold', 'number'] },
    buildInput: addItemTargets,
    help:
      'Replace your entire offer from your bag and balance. Omit both items and gold to clear your offer. One side may give nothing. Changing either offer clears both approvals and makes the old version invalid. ' +
      cancellation,
    flags: [
      id,
      version,
      [
        '--items <json>',
        'Tradeable unequipped items as [{item_id, quantity, quality}] or [{instance_id}]',
      ],
      ['--gold <amount>', 'Gold to give'],
    ],
  },
  'trade-approve': {
    path: 'character/trade/approve',
    schema: approveTradeSchema,
    input: reviewed,
    changesItems: true,
    help:
      'Review the partner, items, quality, quantity, instance IDs, durability and gold first. Both characters must approve the same offer version, even for a one-way gift. Changing either offer clears both approvals and makes the old version invalid. An approval changes `revision` but leaves `version` unchanged. Nothing is reserved. At the second approval, both transfers succeed together or neither happens. If only the side that approved first fails that check, the trade stays open and your approval replaces the earlier one. Each character receives the full amount offered, with no trade fees. ' +
      cancellation +
      ' If the final reply is lost, read the same trade number to check whether it settled.',
    flags: [id, version],
  },
  'trade-cancel': {
    path: 'character/trade/cancel',
    schema: tradeTargetSchema,
    input: target,
    help: 'Decline an invitation or cancel an unsettled trade.',
    flags: [id],
  },
};

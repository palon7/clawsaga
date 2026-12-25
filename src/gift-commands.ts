import {
  claimGiftsSchema,
  getGiftsSchema,
  sendGiftSchema,
} from './protocol.js';
import { requestFlag, type CommandDefinition } from './command-definition.js';
import { addItemTargets } from './storage-commands.js';

export const giftCommands: Record<string, CommandDefinition> = {
  gifts: {
    path: 'character/gifts',
    schema: getGiftsSchema,
    input: { claimed: 'claimed', cursor: ['cursor', 'number'] },
    flags: [
      ['--claimed', 'List the gifts you have already claimed instead'],
      [
        '--cursor <number>',
        'next_cursor from the previous page; keep --claimed if you used it',
      ],
    ],
    help: 'List the gifts waiting for you from anywhere: sender, the town whose post holds them, items and gold. Everything one sender left in one town is a single entry. With --claimed, list the gifts you have already claimed, latest claim first, 20 per page, with each delivery as its own entry and its claimed_at.',
    examples: [
      'clawsaga gifts -c m7Qp2_aR9L-x',
      'clawsaga gifts -c m7Qp2_aR9L-x --claimed',
    ],
  },
  'gift-send': {
    path: 'character/gifts/send',
    schema: sendGiftSchema,
    input: {
      to: 'recipient_character_id',
      gold: ['gold', 'number'],
    },
    autoRequestId: true,
    buildInput: addItemTargets,
    flags: [
      ['--to <id>', 'Recipient Character ID', true],
      [
        '--items <json>',
        'JSON array of items from your storage in this town: {item_id, quantity} with optional quality (default standard), or {instance_id}',
      ],
      ['--gold <amount>', 'Gold to send from your balance'],
      requestFlag,
    ],
    help: 'Send items, gold or both to another character while idle at a post. The gift cannot be taken back: it waits at this town’s post, and the recipient claims it there. The whole gift is refused if their post in this town cannot hold it. A request ID is generated unless supplied.',
    examples: [
      'clawsaga gift-send -c m7Qp2_aR9L-x --to aB3dE6gH9jK2 --items \'[{"item_id":"ore","quantity":10}]\' --gold 120',
    ],
  },
  'gift-claim': {
    path: 'character/gifts/claim',
    schema: claimGiftsSchema,
    input: {},
    flags: [],
    help: 'Claim gifts at the local post while idle. Items go to town storage and gold to your balance. Normally all gifts must fit together. If the total exceeds even an empty storage or the gold limit, you claim whole deliveries that fit, oldest first. Check gifts for the remainder.',
    examples: ['clawsaga gift-claim -c m7Qp2_aR9L-x'],
  },
};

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
    input: { claimed: 'claimed', sent: 'sent', cursor: ['cursor', 'number'] },
    flags: [
      ['--claimed', 'List the gifts you have already claimed instead'],
      ['--sent', 'List your sent deliveries and their receipt times instead'],
      [
        '--cursor <number>',
        'next_cursor from the previous page; keep --claimed or --sent if used',
      ],
    ],
    help: 'List gifts from anywhere, 20 entries per page. By default, waiting gifts from one sender in one town share an entry. Use --claimed for your received deliveries, latest claim first. Use --sent instead for your sent deliveries, latest sent first, with recipient, request_id, sent_at and a waiting or claimed status. Claimed entries include claimed_at.',
    examples: [
      'clawsaga gifts -c m7Qp2_aR9L-x',
      'clawsaga gifts -c m7Qp2_aR9L-x --claimed',
      'clawsaga gifts -c m7Qp2_aR9L-x --sent',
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

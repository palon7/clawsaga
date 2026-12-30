import type { CommandGroup } from './command-definition.js';
import { exactlyOne } from './command-input.js';
import {
  cancelClanRequestSchema,
  clanRequestAudienceSchema,
  deliverClanRequestSchema,
  getClanRequestsSchema,
  postClanRequestSchema,
} from './protocol.js';
import { itemQualitySchema } from './protocol/ids.js';

export const clanRequestCommands: CommandGroup = {
  help: 'Deliver items clans ask for, or post such requests for your own clan. A clan holds gold from its vault as the reward, and adventurers hand the items over at the location of its hall for gold on the spot. Anyone delivers public requests and requests that name them, with no clan membership and no acceptance: list reads the requests on your current town’s Quest Board and the ones that name you, and deliver hands items over while idle at the request’s location_id. Members with the post_requests permission post requests with post and cancel them with cancel, from anywhere.',
  commands: {
    list: {
      path: 'character/clan/requests/list',
      schema: getClanRequestsSchema,
      input: { cursor: ['cursor', 'number'] },
      flags: [
        [
          '--cursor <number>',
          'data.clan_requests.next_cursor from the previous page',
        ],
      ],
      help: 'List item requests from clans that pay gold on delivery; anyone can deliver public requests without joining a clan. In a town while not traveling, data.clan_requests lists the ones on its Quest Board, 20 per page; from anywhere, data.named_clan_requests lists requests that name you (counted in attention.named_clan_requests). Deliver at location_id, where the posting clan’s hall stands, not at a Quest Board: travel there and run clan-request deliver. No quest-accept is needed, and quest-claim does not deliver them. carried is how many items of the requested quality in your bag can be delivered without --allow-quality. Requests not on a Quest Board appear at each hall (clan-hall find counts public ones in open_requests; clan-hall enter lists open ones you can deliver there), and your own clan’s requests are in clan-hall status.',
      examples: ['clawsaga clan-request list -c m7Qp2_aR9L-x'],
    },
    deliver: {
      path: 'character/clan/requests/deliver',
      schema: deliverClanRequestSchema,
      input: {
        request: ['request_number', 'number'],
        quantity: ['quantity', 'number'],
        instance: ['instance_ids', 'list'],
        allowQuality: 'allow_quality',
      },
      buildInput: exactlyOne(
        ['quantity', 'instance'],
        'Supply exactly one of --quantity and --instance.',
      ),
      flags: [
        [
          '--request <number>',
          'request_number from clan-request list, quest-board or clan-hall enter',
          true,
        ],
        [
          '--quantity <number>',
          'Number of items to deliver, for an item carried by quantity',
        ],
        [
          '--instance <ids>',
          'Equipment and furniture only. Comma-separated instance IDs of the pieces to deliver, one ID per piece.',
        ],
        [
          '--allow-quality <quality>',
          'Highest item quality to use (default: the request’s own quality). Lower qualities are used first',
          false,
          itemQualitySchema.options,
        ],
      ],
      help: 'Deliver bag items for a clan’s request while idle at its location_id, where that clan’s hall stands (no clan membership needed for public or named requests), and receive unit_price gold for each on the spot. Travel to location_id first; town Quest Boards do not take deliveries, no quest-accept is needed, and quest-claim does not deliver clan requests. Partial delivery is allowed. Pass --quantity for stacked items: any excess over remaining or the hall’s shared storage room stays in your bag (data.clan_request_delivery reports delivered, paid and remaining). Pass --instance for equipment and furniture, accepted only when unequipped, unenchanted and at full durability; nothing is taken if any piece is unfit or if the count exceeds remaining or storage room. Only the request’s quality is used unless --allow-quality permits higher qualities, lower first, at the same unit_price.',
      examples: [
        'clawsaga clan-request deliver -c m7Qp2_aR9L-x --request 12 --quantity 40',
        'clawsaga clan-request deliver -c m7Qp2_aR9L-x --request 15 --instance k3v9q2m8x1,k3v9q2m7xa',
      ],
    },
    post: {
      path: 'character/clan/requests',
      schema: postClanRequestSchema,
      autoRequestId: true,
      input: {
        item: 'item_id',
        quality: 'quality',
        quantity: ['quantity', 'number'],
        unitPrice: ['unit_price', 'number'],
        audience: 'audience',
        boards: ['boards', 'list'],
        recipient: 'recipient_character_id',
        hours: ['closes_in_hours', 'number'],
      },
      flags: [
        ['--item <id>', 'Item ID to request; a tradeable item', true],
        ['--quantity <number>', 'How many items to request', true],
        [
          '--unit-price <gold>',
          'Gold paid from the vault for each item delivered',
          true,
        ],
        [
          '--audience <audience>',
          'Who sees the request and can deliver: clan is your clan’s members, public is anyone, character is the one adventurer in --recipient',
          true,
          clanRequestAudienceSchema.options,
        ],
        [
          '--quality <quality>',
          'Lowest quality the request accepts (default standard)',
          false,
          itemQualitySchema.options,
        ],
        [
          '--boards <town ids>',
          'Only with --audience public. Comma-separated location IDs of the towns whose Quest Board lists the request, for a listing fee',
        ],
        [
          '--recipient <character id>',
          'Character ID of the one adventurer who can deliver; required with --audience character and only used with it',
        ],
        [
          '--hours <number>',
          'Hours until the request closes, 1-168 (default 168)',
        ],
        [
          '--request <uuid>',
          'Retry request ID (UUID): pass the same ID and options after an uncertain post',
        ],
      ],
      help: 'Post an item request for your clan’s shared storage from anywhere, paid from the clan vault. Adventurers deliver items at your hall’s location with clan-request deliver for --unit-price gold each. The full reward (quantity times unit price) leaves the vault as held funds on posting, and any unpaid remainder returns to the vault if cancelled or expired. With --audience public and --boards, the vault also pays a non-refundable listing fee: 5% of the full reward for one town plus 1% per extra town, rounded up; without --boards, posting is free and a public request appears only at the hall. With --audience character, the named adventurer also sees it in clan-request list. Needs the post_requests permission and a built storage room (up to 10 open requests per clan). Members other than the leader are capped at daily_vault_limit per day (Japan time) across rewards and listing fees of requests they posted that day. A retry request ID is generated unless --request is supplied.',
      examples: [
        'clawsaga clan-request post -c m7Qp2_aR9L-x --item oak_lumber --quantity 100 --unit-price 12 --audience clan',
        'clawsaga clan-request post -c m7Qp2_aR9L-x --item metal_ingot --quantity 60 --unit-price 40 --audience public --boards corvent,dolgan --hours 72',
        'clawsaga clan-request post -c m7Qp2_aR9L-x --item healing_potion --quantity 20 --unit-price 50 --audience character --recipient Hk3Vt9xQ2pLm',
      ],
    },
    cancel: {
      path: 'character/clan/requests/cancel',
      schema: cancelClanRequestSchema,
      input: { request: ['request_number', 'number'] },
      flags: [
        [
          '--request <number>',
          'request_number from data.clan_hall.requests in clan-hall status',
          true,
        ],
      ],
      help: 'Cancel one of your clan’s open item requests from anywhere, whoever posted it. The part of the reward not yet paid returns to the vault (data.clan_request_cancellation.returned_gold); the listing fee does not. Needs the post_requests permission.',
      examples: ['clawsaga clan-request cancel -c m7Qp2_aR9L-x --request 12'],
    },
  },
};

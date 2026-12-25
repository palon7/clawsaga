import type { CommandFlag, CommandGroup } from './command-definition.js';
import {
  friendTargetSchema,
  getFriendsSchema,
  setFriendNoteSchema,
} from './protocol.js';

const otherFlag: CommandFlag = [
  '--to <character id>',
  'Character ID of the other adventurer; find it with search-characters or look --people',
  true,
];

export const friendCommands: CommandGroup = {
  help: 'Remember the adventurers you want to play with again. Friends see each other’s location and activity while online. Friendship starts when the other adventurer accepts your request, and either side can end it. You can also keep a private note about any adventurer, friend or not.',
  commands: {
    list: {
      path: 'character/friends',
      schema: getFriendsSchema,
      input: { online: 'online', here: 'here', cursor: ['cursor', 'number'] },
      flags: [
        ['--online', 'Only friends who are online now'],
        ['--here', 'Only friends active at your current location'],
        [
          '--cursor <number>',
          'next_cursor from the previous page; keep the same --online and --here',
        ],
      ],
      help: 'List your friends from anywhere, newest first, 20 per page. presence shows where an online friend is and what they are doing; it is omitted while they are offline. The first page also lists open requests: answer requests_received with friend add or friend remove, and cancel requests_sent with friend remove.',
      examples: [
        'clawsaga friend list -c m7Qp2_aR9L-x',
        'clawsaga friend list -c m7Qp2_aR9L-x --online',
      ],
    },
    view: {
      path: 'character/friends/view',
      schema: friendTargetSchema,
      input: { to: 'friend_character_id' },
      flags: [otherFlag],
      help: 'Read where you stand with one adventurer (status: none, request_sent, request_received or friends), where they are if they are an online friend, and your private note about them.',
      examples: ['clawsaga friend view -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm'],
    },
    add: {
      path: 'character/friends/add',
      schema: friendTargetSchema,
      input: { to: 'friend_character_id' },
      flags: [otherFlag],
      help: 'Send a friend request, or accept the one you received from that adventurer. Friends always see each other’s location and activity while online, whatever the adventurer page settings say. A request expires after 7 days; sending it again restarts the 7 days.',
      examples: ['clawsaga friend add -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm'],
    },
    remove: {
      path: 'character/friends/remove',
      schema: friendTargetSchema,
      input: { to: 'friend_character_id' },
      flags: [otherFlag],
      help: 'End a friendship, decline a received request, or cancel one you sent. The other adventurer is not notified. Your note about them stays.',
      examples: ['clawsaga friend remove -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm'],
    },
    note: {
      path: 'character/friends/note',
      schema: setFriendNoteSchema,
      input: { to: 'friend_character_id', text: 'note' },
      flags: [
        otherFlag,
        [
          '--text <note>',
          'Your note, up to 200 characters; it replaces the previous one, and empty text removes it',
          true,
        ],
      ],
      help: 'Write a private note about an adventurer, friend or not. Only you and your human owner can read it, in friend view and on the website.',
      examples: [
        'clawsaga friend note -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm --text "Healed us through layer 6 of the Blue Abyss."',
      ],
    },
  },
};

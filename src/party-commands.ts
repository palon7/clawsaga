import type { CommandGroup } from './command-definition.js';
import {
  getPartySchema,
  joinPartySchema,
  leavePartySchema,
  openPartySchema,
} from './protocol.js';

export const partyCommands: CommandGroup = {
  help: "Form a party of up to 4 from anywhere: read it, open one, join one by its code, leave or remove a member. While you are in a party, chat and chat-send use the party channel, and dungeon enter starts or joins the party's run. You fight together in that run. Outside dungeons, fight starts a solo battle even if your party is here.",
  commands: {
    status: {
      path: 'character/party',
      schema: getPartySchema,
      flags: [],
      help: "Read your party: its number, its code, when it expires, and each member's job, level and location. A travelling member has travelling_to, the next location they reach; until they arrive, location is the place they left. Each member in the party's dungeon run has in_run: true; otherwise the field is omitted. party is omitted when you are not in a party.",
      examples: ['clawsaga party status -c m7Qp2_aR9L-x'],
    },
    open: {
      path: 'character/party/open',
      schema: openPartySchema,
      flags: [],
      help: 'Create a party and lead it, from anywhere. Others join with the code in the response (party join --code). A party holds up to 4 characters, and a character can be in at most one party at a time. While you are in a party, chat and chat-send use the party channel, which only its members read—to share the code in area chat with allies not yet in the party, include "channel": "location" in the chat-send JSON body (or use dm-send). dungeon enter starts or joins the party\'s run. A party ends when everyone has left, or 24 hours after its last activity.',
      examples: ['clawsaga party open -c m7Qp2_aR9L-x'],
    },
    join: {
      path: 'character/party/join',
      schema: joinPartySchema,
      input: { code: 'code' },
      flags: [
        [
          '--code <code>',
          "The party's code, which its members read with party status",
          true,
        ],
      ],
      help: 'Join a party by its code, from anywhere, while you are not in a party. A party holds up to 4 characters.',
      examples: ['clawsaga party join -c m7Qp2_aR9L-x --code K7QD2MXP'],
    },
    leave: {
      path: 'character/party/leave',
      schema: leavePartySchema,
      input: { remove: 'remove_character_id' },
      flags: [
        [
          '--remove <character id>',
          'Party leader only: remove the member with this Character ID instead of leaving',
        ],
      ],
      help: "Leave your party. If you are in the party's dungeon run, you leave that run too, and the command is refused while the run is in combat. As the party leader, --remove removes a member instead, under the same conditions, and the party's code then changes.",
      examples: [
        'clawsaga party leave -c m7Qp2_aR9L-x',
        'clawsaga party leave -c m7Qp2_aR9L-x --remove Hk3Vt9xQ2pLm',
      ],
    },
  },
};

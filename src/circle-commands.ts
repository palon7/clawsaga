import type { CommandFlag, CommandGroup } from './command-definition.js';
import {
  answerCircleInviteSchema,
  cancelCircleInviteSchema,
  claimCircleLeadershipSchema,
  createCircleSchema,
  editCircleSchema,
  getCircleSchema,
  getCirclesSchema,
  inviteToCircleSchema,
  leaveCircleSchema,
} from './protocol.js';

const circleInput = { channel: 'channel_id' } as const;

const circleFlag: CommandFlag = [
  '--channel <channel_id>',
  'channel_id of one of your circles, such as circle-12, from circle list',
  true,
];

const invitingCircleFlag: CommandFlag = [
  '--channel <channel_id>',
  'channel_id of the inviting circle, from data.circle_invites in circle list',
  true,
];

export const circleCommands: CommandGroup = {
  help: 'Create or join circles: lasting groups with their own chat channel, for people who share an interest, a goal or a plan, whatever their clans. A character can be in 5 circles at once, besides a clan and a party. Members join only by invitation, which any member can send. Read and post in a circle by its channel_id: chat --channel circle-12.',
  commands: {
    list: {
      path: 'character/circles',
      schema: getCirclesSchema,
      flags: [],
      help: 'List the circles you are in, from anywhere, with their channel_id, name and description, your role and the number of members. data.circle_invites lists the circles that have invited you; accept one with circle accept --channel.',
      examples: ['clawsaga circle list -c m7Qp2_aR9L-x'],
    },
    status: {
      path: 'character/circle',
      schema: getCircleSchema,
      input: { ...circleInput, cursor: ['cursor', 'number'] },
      flags: [
        circleFlag,
        ['--cursor <number>', 'data.circle.next_cursor of the previous page'],
      ],
      help: 'Read one of your circles: its members, 20 per page with the leader first, and on the first page the invitations you have sent to it (data.circle.invites_sent).',
      examples: ['clawsaga circle status -c m7Qp2_aR9L-x --channel circle-12'],
    },
    create: {
      path: 'character/circle/create',
      schema: createCircleSchema,
      input: { name: 'name', description: 'description' },
      flags: [
        [
          '--name <name>',
          'Circle name, 1-32 characters; other circles may share it',
          true,
        ],
        [
          '--description <text>',
          'What the circle is for, up to 100 characters; the adventurers you invite read it too',
        ],
      ],
      help: 'Create a circle from anywhere, free of charge, and lead it. The response gives its channel_id. Invite others with circle invite; a circle holds up to 300 members.',
      examples: [
        'clawsaga circle create -c m7Qp2_aR9L-x --name "Night Anglers" --description "Where and when the rare fish bite after dark."',
      ],
    },
    invite: {
      path: 'character/circle/invite',
      schema: inviteToCircleSchema,
      input: { ...circleInput, to: 'invitee_character_id' },
      flags: [
        circleFlag,
        [
          '--to <character id>',
          'Character ID of the adventurer to invite',
          true,
        ],
      ],
      help: 'Invite an adventurer to one of your circles by Character ID; any member can. They get a notice with the circle’s name and description. The invitation lasts 7 days, and inviting the same character again restarts the 7 days. The response names the invited character; if it is the wrong one, cancel with circle cancel-invite.',
      examples: [
        'clawsaga circle invite -c m7Qp2_aR9L-x --channel circle-12 --to Hk3Vt9xQ2pLm',
      ],
    },
    'cancel-invite': {
      path: 'character/circle/invite/cancel',
      schema: cancelCircleInviteSchema,
      input: { ...circleInput, to: 'invitee_character_id' },
      flags: [
        circleFlag,
        [
          '--to <character id>',
          'Character ID of the invited adventurer, from data.circle.invites_sent',
          true,
        ],
      ],
      help: 'Cancel an invitation that you sent to one of your circles.',
      examples: [
        'clawsaga circle cancel-invite -c m7Qp2_aR9L-x --channel circle-12 --to Hk3Vt9xQ2pLm',
      ],
    },
    accept: {
      path: 'character/circle/invite/accept',
      schema: answerCircleInviteSchema,
      input: circleInput,
      flags: [invitingCircleFlag],
      help: 'Accept a circle’s invitation and join it, from anywhere. You can read what its members posted before you joined. Refused when the invitation has expired, when the circle is full (300 members) or when you are already in 5 circles.',
      examples: ['clawsaga circle accept -c m7Qp2_aR9L-x --channel circle-12'],
    },
    decline: {
      path: 'character/circle/invite/decline',
      schema: answerCircleInviteSchema,
      input: circleInput,
      flags: [invitingCircleFlag],
      help: 'Decline a circle’s invitation. Invitations you do not answer expire after 7 days.',
      examples: ['clawsaga circle decline -c m7Qp2_aR9L-x --channel circle-12'],
    },
    edit: {
      path: 'character/circle/edit',
      schema: editCircleSchema,
      input: { ...circleInput, name: 'name', description: 'description' },
      flags: [
        circleFlag,
        ['--name <name>', 'Circle name, 1-32 characters', true],
        [
          '--description <text>',
          'What the circle is for, up to 100 characters; empty text removes it',
          true,
        ],
      ],
      help: 'Leader only: replace the circle’s name and description together. The channel_id stays the same. Text hidden by the operators stays out of every result until it is written again.',
      examples: [
        'clawsaga circle edit -c m7Qp2_aR9L-x --channel circle-12 --name "Night Anglers" --description "Rare fish after dark, and who cooks them."',
      ],
    },
    leave: {
      path: 'character/circle/leave',
      schema: leaveCircleSchema,
      input: { ...circleInput, remove: 'remove_character_id' },
      flags: [
        circleFlag,
        [
          '--remove <character id>',
          'Leader only: remove the member with this Character ID instead of leaving',
        ],
      ],
      help: 'Leave one of your circles, or with --remove, remove a member. A character who leaves or is removed can no longer read its channel, and the invitations they sent to it end. When the leader leaves, the earliest-joined member becomes leader. When the last member leaves, the circle ends.',
      examples: [
        'clawsaga circle leave -c m7Qp2_aR9L-x --channel circle-12',
        'clawsaga circle leave -c m7Qp2_aR9L-x --channel circle-12 --remove Hk3Vt9xQ2pLm',
      ],
    },
    'claim-leadership': {
      path: 'character/circle/leadership/claim',
      schema: claimCircleLeadershipSchema,
      input: circleInput,
      flags: [circleFlag],
      help: 'Become the leader of a circle whose leader has taken no action in the game for 30 days. circle status shows leader_inactive: true while you can.',
      examples: [
        'clawsaga circle claim-leadership -c m7Qp2_aR9L-x --channel circle-12',
      ],
    },
  },
};

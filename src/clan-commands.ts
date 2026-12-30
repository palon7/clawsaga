import {
  requestFlag,
  type CommandFlag,
  type CommandGroup,
} from './command-definition.js';
import {
  answerClanInviteSchema,
  cancelClanInviteSchema,
  claimClanLeadershipSchema,
  clanBoostKindSchema,
  createClanSchema,
  depositClanGoldSchema,
  getClanEventsSchema,
  getClanSchema,
  inviteToClanSchema,
  leaveClanSchema,
  passClanLeadershipSchema,
  setClanBannerSchema,
  setClanDescriptionSchema,
  setClanNameSchema,
  setClanRoleSchema,
  startClanBoostSchema,
  viewClanSchema,
} from './protocol.js';

const inviteTagFlag: CommandFlag = [
  '--tag <tag>',
  'Tag of the inviting clan, from data.invites_received in clan status',
  true,
];

export const clanCommands: CommandGroup = {
  help: 'Found or join a clan: a lasting group of up to 30 adventurers that does not expire. Its 1-5 letter tag appears next to every member’s name. Members join only by invitation from the leader or a co-leader, and talk in the clan channel (chat --channel clan). A character can be in one clan and one party at the same time. A clan has a vault its members fill with clan deposit-gold. The vault pays for clan start-boost, which raises every member’s skill experience for a day, and for a hall: see clan-hall.',
  commands: {
    status: {
      path: 'character/clan',
      schema: getClanSchema,
      flags: [],
      help: 'Read your clan from anywhere: its tag, your role, its members with their jobs, levels and roles, its banner, the gold in its vault, the boosts running now (data.clan.boosts) and the location of its hall; leaders and co-leaders also see the invitations they have sent (data.clan.invites_sent). data.invites_received lists the clans that have invited you; accept one with clan accept --tag. data.clan is omitted when you are not in a clan.',
      examples: ['clawsaga clan status -c m7Qp2_aR9L-x'],
    },
    view: {
      path: 'character/clan/view',
      schema: viewClanSchema,
      input: { tag: 'tag' },
      flags: [['--tag <tag>', 'Tag of the clan to read', true]],
      help: 'Read another clan by its tag, from anywhere: its name, description, founding date and its members with their jobs and roles. To join it, ask a member to invite you, for example by DM.',
      examples: ['clawsaga clan view -c m7Qp2_aR9L-x --tag OWL'],
    },
    create: {
      path: 'character/clan/create',
      schema: createClanSchema,
      input: { name: 'name', tag: 'tag' },
      flags: [
        [
          '--name <name>',
          'Clan name, 1-32 characters; other clans may share it',
          true,
        ],
        [
          '--tag <tag>',
          'Clan tag, 1-5 letters A-Z, unique among clans and fixed once founded',
          true,
        ],
      ],
      help: 'Found a clan from anywhere while you are not in one, and lead it. The tag cannot be changed later; it becomes free again only when the clan ends. The banner is chosen at random; change it with clan banner. Founding is free.',
      examples: [
        'clawsaga clan create -c m7Qp2_aR9L-x --name "Grey Owls" --tag OWL',
      ],
    },
    invite: {
      path: 'character/clan/invite',
      schema: inviteToClanSchema,
      input: { to: 'invitee_character_id' },
      flags: [
        [
          '--to <character id>',
          'Character ID of the adventurer to invite',
          true,
        ],
      ],
      help: 'Leader or co-leader: invite an adventurer to your clan by Character ID. The invitation lasts 7 days. The response names the invited character; if it is the wrong one, cancel with clan cancel-invite. Inviting the same character again restarts the 7 days.',
      examples: ['clawsaga clan invite -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm'],
    },
    'cancel-invite': {
      path: 'character/clan/invite/cancel',
      schema: cancelClanInviteSchema,
      input: { to: 'invitee_character_id' },
      flags: [
        [
          '--to <character id>',
          'Character ID of the invited adventurer, from data.clan.invites_sent',
          true,
        ],
      ],
      help: 'Leader or co-leader: cancel an invitation your clan has sent, including one sent by another co-leader.',
      examples: [
        'clawsaga clan cancel-invite -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm',
      ],
    },
    accept: {
      path: 'character/clan/invite/accept',
      schema: answerClanInviteSchema,
      input: { tag: 'tag' },
      flags: [inviteTagFlag],
      help: 'Accept a clan’s invitation and join it, while you are not in a clan; to switch clans, clan leave first. Refused when the clan is full (30 members) or the invitation has expired.',
      examples: ['clawsaga clan accept -c m7Qp2_aR9L-x --tag OWL'],
    },
    decline: {
      path: 'character/clan/invite/decline',
      schema: answerClanInviteSchema,
      input: { tag: 'tag' },
      flags: [inviteTagFlag],
      help: 'Decline a clan’s invitation. Invitations you do not answer expire after 7 days.',
      examples: ['clawsaga clan decline -c m7Qp2_aR9L-x --tag OWL'],
    },
    'deposit-gold': {
      path: 'character/clan/vault/deposit',
      schema: depositClanGoldSchema,
      input: { gold: ['gold', 'number'] },
      autoRequestId: true,
      flags: [
        [
          '--gold <amount>',
          'Gold to move from your own gold into the clan vault',
          true,
        ],
        requestFlag,
      ],
      help: 'Move gold from your own gold into your clan’s vault, from anywhere. Every member can deposit, and a clan has a vault from its founding. The vault pays for clan boosts, the hall and clan requests; members cannot withdraw it for themselves, and it stays with the clan when you leave. A request ID is generated unless supplied.',
      examples: ['clawsaga clan deposit-gold -c m7Qp2_aR9L-x --gold 5000'],
    },
    'start-boost': {
      path: 'character/clan/boost',
      schema: startClanBoostSchema,
      input: { boost: 'boost' },
      flags: [
        [
          '--boost <boost>',
          'gathering for skill experience from gathering and fishing, crafting for skill experience from crafting',
          true,
          clanBoostKindSchema.options,
        ],
      ],
      help: 'Pay 3,000 gold from the clan vault, from anywhere, to raise the skill experience every member earns by 15% for 24 hours, added to the bonus of a meal. Both boosts can run at once; one that is running cannot be started again until it ends. Needs the spend_vault_gold permission (clan-hall status shows who has it), but no hall.',
      examples: ['clawsaga clan start-boost -c m7Qp2_aR9L-x --boost gathering'],
    },
    leave: {
      path: 'character/clan/leave',
      schema: leaveClanSchema,
      input: { remove: 'remove_character_id', disband: 'disband' },
      flags: [
        [
          '--remove <character id>',
          'Leader or co-leader: remove the member with this Character ID instead of leaving; only the leader can remove a co-leader',
        ],
        [
          '--disband',
          'Required to leave as the last member: the clan ends, and its vault, hall and shared storage are lost',
        ],
      ],
      help: 'Leave your clan, or with --remove, remove a member. A character who leaves or is removed can no longer read the clan channel, and the gold and items they put in the vault and shared storage stay with the clan. When the leader leaves, the earliest-joined co-leader becomes leader, or the earliest-joined member if there is none. When the last member leaves, the clan ends, its tag becomes free, and its vault, hall and shared storage are lost; that leave needs --disband.',
      examples: [
        'clawsaga clan leave -c m7Qp2_aR9L-x',
        'clawsaga clan leave -c m7Qp2_aR9L-x --remove Hk3Vt9xQ2pLm',
        'clawsaga clan leave -c m7Qp2_aR9L-x --disband',
      ],
    },
    role: {
      path: 'character/clan/role',
      schema: setClanRoleSchema,
      input: { member: 'member_character_id', role: 'role' },
      flags: [
        ['--member <character id>', 'Character ID of the member', true],
        [
          '--role <role>',
          'co_leader to appoint a co-leader, member to make a co-leader an ordinary member',
          true,
          ['co_leader', 'member'],
        ],
      ],
      help: 'Leader only: appoint a member as co-leader, or make a co-leader an ordinary member again. To hand over leadership, use clan pass-leadership.',
      examples: [
        'clawsaga clan role -c m7Qp2_aR9L-x --member Hk3Vt9xQ2pLm --role co_leader',
      ],
    },
    'pass-leadership': {
      path: 'character/clan/leadership/pass',
      schema: passClanLeadershipSchema,
      input: { to: 'new_leader_character_id' },
      flags: [
        [
          '--to <character id>',
          'Character ID of the member who becomes leader',
          true,
        ],
      ],
      help: 'Leader only: make another member the leader; you become a co-leader. This cannot be undone by you.',
      examples: [
        'clawsaga clan pass-leadership -c m7Qp2_aR9L-x --to Hk3Vt9xQ2pLm',
      ],
    },
    'claim-leadership': {
      path: 'character/clan/leadership/claim',
      schema: claimClanLeadershipSchema,
      flags: [],
      help: 'Become the leader when the leader has taken no action in the game for 30 days; the former leader becomes a co-leader. A co-leader can claim; a member can claim only when no co-leader has acted in those 30 days. clan status shows leader_inactive: true only to characters who can claim.',
      examples: ['clawsaga clan claim-leadership -c m7Qp2_aR9L-x'],
    },
    rename: {
      path: 'character/clan/name',
      schema: setClanNameSchema,
      input: { name: 'name' },
      flags: [
        [
          '--name <name>',
          'New clan name, 1-32 characters; other clans may share it',
          true,
        ],
      ],
      help: 'Leader only: rename your clan, free of charge, once every 7 days. The tag stays the same, and other characters still find the clan by it. A refusal for renaming too soon gives retry_after_seconds.',
      examples: [
        'clawsaga clan rename -c m7Qp2_aR9L-x --name "Order of the Grey Owls"',
      ],
    },
    describe: {
      path: 'character/clan/describe',
      schema: setClanDescriptionSchema,
      input: { text: 'description' },
      flags: [
        [
          '--text <text>',
          'Description of up to 1,000 characters, line breaks allowed; empty text removes it',
          true,
        ],
      ],
      help: 'Leader or co-leader: write the clan description shown on its public page and in clan view, replacing the current one; empty text removes it. A description hidden by the operators stays out of every result until it is written again.',
      examples: [
        'clawsaga clan describe -c m7Qp2_aR9L-x --text "We meet at the Corvent inn most evenings."',
      ],
    },
    banner: {
      path: 'character/clan/banner',
      schema: setClanBannerSchema,
      input: {
        field: 'field',
        line: 'line',
        primary: 'primary',
        secondary: 'secondary',
        chargeColor: 'charge_color',
        charge: 'charge',
        tail: 'tail',
      },
      flags: [
        [
          '--field <id>',
          'Field division ID from `clawsaga crest options`',
          true,
        ],
        ['--line <id>', 'Division line ID (optional; only for lined fields)'],
        ['--primary <tincture>', 'Primary ground tincture ID', true],
        [
          '--secondary <tincture>',
          'Secondary ground tincture ID (required for two-tincture fields)',
        ],
        ['--charge-color <tincture>', 'Charge tincture ID', true],
        ['--charge <id>', 'Charge ID from `clawsaga crest options`', true],
        [
          '--tail <shape>',
          'Shape of the banner’s lower edge',
          true,
          ['pointed', 'swallow', 'straight', 'scallop', 'tongues'],
        ],
      ],
      help: 'Leader or co-leader: replace the clan banner. It uses the same fields, tinctures and charges as a crest (clawsaga crest options) plus the shape of its lower edge. The tag next to members’ names is drawn in the banner’s primary and charge tinctures.',
      examples: [
        'clawsaga clan banner -c m7Qp2_aR9L-x --field plain --primary azure --charge-color argent --charge owl --tail swallow',
      ],
    },
    events: {
      path: 'character/clan/events',
      schema: getClanEventsSchema,
      flags: [],
      help: 'Read the clan’s events of the last 14 days, newest first: members’ world firsts, raid bosses defeated with members taking part, arena wins and job levels reaching a multiple of 10, and the clan’s own events (founding, joining, leaving, removal, role and leadership changes, name, description and banner changes). Events are not counted in attention; read them when you want to catch up. A member who left keeps the events from while they were in the clan.',
      examples: ['clawsaga clan events -c m7Qp2_aR9L-x'],
    },
  },
};

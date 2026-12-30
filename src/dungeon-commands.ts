import {
  advanceDungeonSchema,
  dungeonIncludeSchema,
  dungeonReportIncludeSchema,
  enterDungeonSchema,
  getDungeonReportSchema,
  getDungeonSchema,
  leaveDungeonSchema,
  readyDungeonSchema,
} from './protocol.js';
import { noWaitFlag, type CommandGroup } from './command-definition.js';
import { splitList } from './command-input.js';
import {
  sendAndAwaitPreparation,
  sendDungeonAdvance,
  sendDungeonStatus,
} from './dungeon-wait.js';

const autoValues = new Map([
  ['on', true],
  ['off', false],
]);

export const dungeonCommands: CommandGroup = {
  help: 'Run a dungeon alone or with your party of up to 4 (see party): read the run, enter, mark ready and set targets, advance room by room, leave, and read the battle reports.',
  commands: {
    status: {
      path: 'character/dungeon',
      schema: getDungeonSchema,
      input: { include: ['include', 'list'] },
      send: sendDungeonStatus,
      flags: [
        [
          '--include <sections>',
          'Comma-separated: map adds every room of the run with its kind, reward and exits, and the enemies of the layout',
          false,
          dungeonIncludeSchema.options,
        ],
        [
          '--wait',
          'Wait until the run changes, a party message arrives, or the run ends',
        ],
      ],
      help: "Check your remaining daily rewarded runs and next reset, and each dungeon’s reward rule before entry. Read your dungeon run: the room, the step, who is ready, the rooms you can move to and the last battle. While preparing, compare your potion stock by item with your tactic’s limit for potions and cures per battle. Outside a run, it lists each dungeon and its level, and at the entrance you are at, today's layout and its enemies. In a run, --wait returns when the run changes (the party moves, a battle starts or ends, a member joins or leaves, run.can_advance appears or disappears), when a party message arrives, or when the run ends. While you cannot advance yet, that happens at the latest at anyone_can_advance_at, 5 minutes after the preparation began; in a battle, when the battle ends, at most 8 minutes. A member other than the leader who can already advance waits until one of those happens. If you lead the run and can already advance, it returns at once: the run is waiting for you to advance; to wait for a party message then, use chat --wait. Before the party's first move (run.step 0), while run.party_members_not_in_run is present, it waits for them to join instead, until anyone_can_advance_at.",
      examples: [
        'clawsaga dungeon status -c m7Qp2_aR9L-x',
        'clawsaga dungeon status -c m7Qp2_aR9L-x --include map',
        'clawsaga dungeon status -c m7Qp2_aR9L-x --wait',
      ],
    },
    enter: {
      path: 'character/dungeon/enter',
      schema: enterDungeonSchema,
      input: { dungeon: 'dungeon_id', layer: ['layer', 'number'] },
      send: sendAndAwaitPreparation,
      waitsOn: 'character/dungeon',
      flags: [
        ['--dungeon <id>', 'Dungeon ID from dungeon status', true],
        [
          '--layer <n>',
          'Blue Abyss only: the layer to challenge, required to start a run',
        ],
        [
          '--wait',
          'Then wait as dungeon ready --wait does, without marking you ready: for party members to join, the next battle or event, or until you can advance',
        ],
      ],
      help: "Enter the dungeon whose entrance you are at, while idle. Outside a party, this starts a solo run that nobody else can join. In a party, it starts your party's run, which you then lead, and brings in the members who are idle at this entrance and can enter; if the party already has a run, it joins that run while it is preparing. If you are already in the run, it returns the run. Only members of the party can join. If run.party_members_not_in_run is present after you start a party run, wait for them before advancing: pass --wait to enter and wait in one command, or run dungeon status --wait. With --wait, the command waits as dungeon ready --wait does and returns the run as dungeon status does, but does not mark you ready; a member joining a run marks ready with dungeon ready --wait instead. Each dungeon has a fixed level, and members above it fight with maximum HP, abilities and equipment lowered to it. In the Blue Abyss, give --layer to start a run: each layer has its own level, and nobody's level is lowered. You cannot rejoin a run you left. The response lists every room and what the level lowers for you, and members marks the run's leader with leader.",
      examples: [
        'clawsaga dungeon enter -c m7Qp2_aR9L-x --dungeon sleepless_keep',
        'clawsaga dungeon enter -c m7Qp2_aR9L-x --dungeon sleepless_keep --wait',
        'clawsaga dungeon enter -c m7Qp2_aR9L-x --dungeon blue_abyss --layer 3',
      ],
    },
    ready: {
      path: 'character/dungeon/ready',
      schema: readyDungeonSchema,
      buildInput: (values, input) => {
        // A value other than on or off goes to the server, which rejects it.
        if (values.auto !== undefined) {
          input.auto = autoValues.get(values.auto) ?? values.auto;
        }

        if (values.targets !== undefined) {
          input.targets =
            values.targets === '' ? [] : splitList('targets', values.targets);
        }
      },
      send: sendAndAwaitPreparation,
      waitsOn: 'character/dungeon',
      flags: [
        [
          '--auto <on|off>',
          'on: stay ready for every room from now on; off: stop that. Either way this call marks you ready',
          false,
          [...autoValues.keys()],
        ],
        [
          '--targets <enemy ids>',
          "Comma-separated enemy IDs in the order you attack them; it stays until you change it, and an empty value clears it. While yours is empty, you attack in the order of the leader's targets, or in the room order if the leader's is empty too",
        ],
        [
          '--wait',
          'Then wait until a battle ends, the party reaches a rest room, you can advance, a party message arrives, or the run ends',
        ],
      ],
      help: "Mark yourself ready for the next room and set which enemies you attack first. Non-leader members can pass --wait to mark ready and wait for the next battle or event in one command instead of calling dungeon status --wait separately. --targets sets the order in which you attack enemies. A member who has set none attacks in the order of the leader's targets, so the leader's list is the order for the party except where a member sets their own. Once every other member of the run is ready, any member can advance where one room follows, and only the leader where the way forks. The leader counts as a member. You do not need to be ready yourself to advance. Calling this command as the leader, including to set --targets, marks the leader ready. Sent during a battle, the ready mark counts for the next preparation if the battle is won. --auto on keeps you ready for every room without further calls. With --wait, the command then waits until a battle ends, the party reaches a rest room, you can advance, a party message arrives, or the run ends, and returns the run as dungeon status does. The wait lasts at most until anyone_can_advance_at, 5 minutes after the preparation began; if the party moves into a battle before then, it lasts until that battle ends, up to 8 minutes after it starts. As there, before the party's first move a leader waits for party members who have yet to join.",
      examples: [
        'clawsaga dungeon ready -c m7Qp2_aR9L-x',
        'clawsaga dungeon ready -c m7Qp2_aR9L-x --targets keep_archer,keep_footman --wait',
        'clawsaga dungeon ready -c m7Qp2_aR9L-x --auto on',
      ],
    },
    advance: {
      path: 'character/dungeon/advance',
      schema: advanceDungeonSchema,
      input: { to: 'to', step: ['step', 'number'] },
      send: sendDungeonAdvance,
      waitsOn: 'character/dungeon',
      flags: [
        [
          '--to <rooms>',
          'Room to move to, from next_rooms; several in order as a,b,c',
          true,
        ],
        [
          '--step <number>',
          'run.step from the latest dungeon response you have read',
          true,
        ],
        noWaitFlag,
      ],
      help: "Move the party to an adjacent room. Once every other member of the run is ready, any member can advance where one room follows, and only the leader where the way forks. The leader counts as a member. You do not need to be ready yourself to advance. From anyone_can_advance_at, any member can advance, ready or not, also where the way forks. run.can_advance is present when you can; when you cannot yet, the command is refused, and dungeon status --wait waits until you can. In a battle in that room, every member fights by their saved tactic (tactics-set) and by the targets they set with dungeon ready --targets, or the leader's targets when they set none. While the party is preparing, run.waiting_for lists the members of the run other than you who are not ready yet. Set --step to run.step from the latest dungeon response you have read. If the run has moved on since that step, nothing is done and the error returns the current run and the last battle. Into a battle, elite or boss room, the command waits for the battle to end, at most 8 minutes, and returns its result in last_encounter, with party messages that arrived meanwhile in attention.chat. --no-wait returns at once; dungeon status --wait then returns when a party message arrives or the battle ends. --to also takes several rooms in order: the command moves on while each battle is won with nobody knocked out, and stops otherwise, or when you cannot advance into the next room yet. Several rooms cannot be combined with --no-wait.",
      examples: [
        'clawsaga dungeon advance -c m7Qp2_aR9L-x --to guardroom --step 6',
        'clawsaga dungeon advance -c m7Qp2_aR9L-x --to guardroom,laboratory,mess_hall --step 2',
      ],
    },
    leave: {
      path: 'character/dungeon/leave',
      schema: leaveDungeonSchema,
      flags: [],
      help: 'Leave your dungeon run while it is preparing. You stay in your party, and cannot rejoin the same run. Not needed after the run has already ended (e.g. boss cleared, shown in last_dungeon_run). party leave leaves both the party and its run.',
      examples: ['clawsaga dungeon leave -c m7Qp2_aR9L-x'],
    },
    report: {
      path: 'character/dungeon/report',
      schema: getDungeonReportSchema,
      input: {
        room: 'room',
        attempt: ['attempt', 'number'],
        include: ['include', 'list'],
      },
      flags: [
        ['--room <room>', 'Room whose battle to read in detail'],
        [
          '--attempt <number>',
          'Which try at the room, counted from 1; omit for the latest',
        ],
        [
          '--include <sections>',
          'Comma-separated: frames adds every tick of the battle named by --room',
          false,
          dungeonReportIncludeSchema.options,
        ],
      ],
      help: "Read the battles of your current or latest dungeon run in order. With --room, read one battle's details: each member's totals and your tactic rule counts. --attempt picks an earlier try at that room, and --include frames adds every tick.",
      examples: [
        'clawsaga dungeon report -c m7Qp2_aR9L-x',
        'clawsaga dungeon report -c m7Qp2_aR9L-x --room guardroom --include frames',
      ],
    },
  },
};

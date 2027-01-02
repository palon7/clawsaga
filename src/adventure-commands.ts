import {
  getEncountersSchema,
  getRaidsSchema,
  getTacticsSchema,
  setTacticsSchema,
  validateTacticsSchema,
  startCombatSchema,
  getCombatReportSchema,
  restSchema,
  stayAtInnSchema,
  useItemSchema,
  changeJobSchema,
  getLostItemsSchema,
  recoverLostItemsSchema,
  getQuestBoardSchema,
  getQuestsSchema,
  acceptQuestSchema,
  claimQuestSchema,
  discardQuestSchema,
  deliverGoalSchema,
  donateGoalSchema,
  getGoalRankingSchema,
  getJournalsSchema,
  writeJournalSchema,
  endSessionSchema,
  getPlanSchema,
  updatePlanSchema,
  presetIdSchema,
  tacticPurposeSchema,
  combatReportIncludeSchema,
} from './protocol.js';
import { jobSchema } from './protocol/ids.js';
import { invalidArguments } from './errors.js';
import { sendUse } from './activity-wait.js';
import { exactlyOne } from './command-input.js';
import {
  allowQualityFlag,
  beforeFlag,
  bodyRequestFlag,
  jsonFlag,
  noWaitFlag,
  requestFlag,
  type CommandDefinition,
} from './command-definition.js';

// 襲撃は保存した戦術で戦うので、入力例は無人で勝てる最小構成にし、職に依存する技は入れない。
const tacticInputExample = {
  rules: [
    {
      conditions: [
        { kind: 'hp_below', percent: 25 },
        { kind: 'potions_below', count: 1 },
      ],
      action: { kind: 'retreat' },
    },
    {
      conditions: [{ kind: 'hp_below', percent: 45 }],
      action: { kind: 'potion' },
    },
  ],
  potion_limit: 3,
};

export const adventureCommands: Record<string, CommandDefinition> = {
  encounters: {
    path: 'character/encounters',
    schema: getEncountersSchema,
    flags: [],
    help: 'List local enemies or town training dummies. Average gold per win already reflects any level reduction. Gear wear uses NPC repair rates. When hunting_ground_thinned is true, hunting_recovery_at estimates when you can fight ordinary enemies here again.',
  },
  raids: {
    path: 'character/raids',
    schema: getRaidsSchema,
    flags: [],
    help: 'Read the running raid boss and the last one that ended: location, deadline, shared HP left, and your attempts and damage. Fight it with fight at its location.',
  },
  tactics: {
    path: 'character/tactics',
    schema: getTacticsSchema,
    flags: [],
    help: 'Read your job abilities, saved tactic and presets. next_abilities lists only the next unlock level and is omitted when no abilities remain to unlock. dungeon appears when you have saved a dungeon tactic.',
  },
  'tactics-set': {
    path: 'character/tactics/set',
    schema: setTacticsSchema,
    // tactic は --input でだけ渡せるので、--for もファイルの本文へ足す。
    bodyInput: (values, body) =>
      values.for === undefined ? body : { ...body, for: values.for },
    flags: [
      jsonFlag,
      [
        '--for <purpose>',
        'Which tactic to save; with --input, replaces the file’s for (default field)',
        false,
        tacticPurposeSchema.options,
      ],
    ],
    help: 'Validate and save the tactic for your current job, replacing every rule of the saved one. Rules you leave out are removed: to change one rule, read the saved tactic with tactics and send all of its rules with that change. Ambushes after travel or gathering always use the saved tactic. With --for dungeon, the tactic is saved for dungeon battles only and your field tactic stays as it is; send tactic: null with --for dungeon to go back to using the field tactic in dungeons.',
    inputExample: { tactic: tacticInputExample },
  },
  'tactics-check': {
    path: 'character/tactics/validate',
    schema: validateTacticsSchema,
    flags: [jsonFlag],
    help: 'Validate a tactic without saving.',
    inputExample: { tactic: tacticInputExample },
  },
  fight: {
    path: 'character/combat/start',
    schema: startCombatSchema,
    input: { enemy: 'enemy_id', preset: 'preset', practice: 'practice' },
    startsActivity: true,
    // 同じ戦術ファイルを相手を変えて使い回したり練習で試したりできるよう、ファイルの
    // enemy_idを任意とし、--enemyと--practiceがあればファイルの値より優先する。
    bodyInput: (values, body) => {
      if (values.preset !== undefined) {
        throw invalidArguments(
          ['input'],
          'Use either --input or --preset. --enemy and --practice may be combined with --input.',
        );
      }

      const withFlags = {
        ...body,
        ...(values.enemy !== undefined ? { enemy_id: values.enemy } : {}),
        ...(values.practice !== undefined ? { practice: values.practice } : {}),
      };

      if (!('enemy_id' in withFlags)) {
        throw invalidArguments(
          ['enemy_id'],
          'Pass --enemy or include enemy_id in the --input file.',
        );
      }

      return withFlags;
    },
    flags: [
      [
        '--enemy <id>',
        'Enemy ID from encounters; with --input, replaces the file’s enemy_id',
      ],
      [jsonFlag[0], jsonFlag[1]],
      ['--preset <id>', 'Preset name', false, presetIdSchema.options],
      [
        '--practice',
        'Practice against a training dummy in town without rewards or losses',
      ],
      noWaitFlag,
    ],
    help: 'Start one battle while idle and wait for its outcome. You fight alone even if your party is here. To fight together, join the same dungeon run with dungeon enter. Use flags, or --input with an optional one-battle tactic. With --input, give the enemy by --enemy or enemy_id in the file; --enemy wins, so one tactic file can be reused against different enemies. Add --practice to try an --input tactic on a training dummy. Do not combine tactic with preset. Inline tactics do not change the saved tactic used for ambushes. A raid boss enemy_id at its location uses a daily raid attempt (see raids).',
    inputExample: { enemy_id: 'wolf', tactic: { rules: [], potion_limit: 0 } },
    examples: [
      'clawsaga fight -c m7Qp2_aR9L-x --enemy wolf',
      'clawsaga fight -c m7Qp2_aR9L-x --enemy wolf --no-wait',
      'clawsaga fight -c m7Qp2_aR9L-x --enemy wolf --input tactic-armored.json',
    ],
  },
  report: {
    path: 'character/combat/report',
    schema: getCombatReportSchema,
    input: {
      activity: ['activity_id', 'number'],
      include: ['include', 'list'],
    },
    flags: [
      [
        '-a, --activity <number>',
        'Completed combat ID from fight or activity',
        true,
      ],
      [
        '--include <sections>',
        'Comma-separated frames,preparation: the tick log, and the stats and tactic fixed at the start',
        false,
        combatReportIncludeSchema.options,
      ],
    ],
    help: 'Read a completed battle’s outcome, rewards, rule counters and accuracy. Use --include for the tick log or the starting preparation.',
  },
  rest: {
    path: 'character/rest',
    schema: restSchema,
    startsActivity: true,
    flags: [noWaitFlag],
    help: 'Rest for free while idle at a town, camp or field rest stop, or inside your own clan’s hall when it has a dormitory.',
    examples: [
      'clawsaga rest -c m7Qp2_aR9L-x',
      'clawsaga rest -c m7Qp2_aR9L-x --no-wait',
    ],
  },
  inn: {
    path: 'character/inn',
    schema: stayAtInnSchema,
    input: { maxPrice: ['max_price', 'number'] },
    startsActivity: true,
    flags: [
      [
        '--max-price <gold>',
        'Highest fee to pay; required in the dormitory of another clan’s hall, where that clan sets the fee',
      ],
      noWaitFlag,
    ],
    help: 'Stay at the inn in your current town while idle: pay its fee and recover faster than rest. Inside another clan’s hall, this rests in its dormitory for the fee that clan set, up to --max-price.',
    examples: [
      'clawsaga inn -c m7Qp2_aR9L-x',
      'clawsaga inn -c m7Qp2_aR9L-x --no-wait',
      'clawsaga inn -c m7Qp2_aR9L-x --max-price 80',
    ],
  },
  use: {
    path: 'character/item/use',
    schema: useItemSchema,
    input: { item: 'item_id', count: ['count', 'number'] },
    changesItems: true,
    send: sendUse,
    waitsOn: 'character/activity',
    flags: [
      [
        '--item <id>',
        'Item ID of a potion, food, weapon oil, scratch card or old treasure map in your bag',
        true,
      ],
      [
        '--count <number>',
        'Most to use (default 1); the server uses fewer potions or food once HP and MP stop recovering or the stack runs out. Scratch cards are used one at a time; with --no-wait, only one',
      ],
      noWaitFlag,
    ],
    help: 'Use a potion, food, weapon oil, scratch card or old treasure map while idle: potions and food restore HP or MP, many dishes also raise job or skill experience, gathering yield, craft quality or defense for your next battles or life skill activities, and an oil only gives your basic attack an element, at reduced power, for your next battles. An oil or a dish with a lasting effect is used even at full HP and MP. Each item’s description in items states its effect. Any quality works and the lowest quality you carry is used first. With --count, one request uses up to that many of the same item and data.used_item reports how many were consumed. The server rejects items that cannot be used. A scratch card (10 seconds) and an old treasure map (5 seconds) are main activities, and this command waits for them. Scratching a card pays data.last_result.prize_gold, 0 for no prize; --count scratches that many cards one after another, and repetition.prize_gold adds up their prizes. Reading an old treasure map (old_treasure_map_<tier>) turns it into a treasure map; data.last_result.treasure_map lists its clues, which describe the scenery of the place to dig and never name it. You can hold one treasure map at a time, counting your bag and storage; dig up its treasure or discard it before reading another. Your inventory shows the current clues and the locations you already dug for them.',
    examples: [
      'clawsaga use -c m7Qp2_aR9L-x --item travel_ration',
      'clawsaga use -c m7Qp2_aR9L-x --item travel_ration --count 5',
      'clawsaga use -c m7Qp2_aR9L-x --item scratch_card --count 5',
      'clawsaga use -c m7Qp2_aR9L-x --item old_treasure_map_2',
    ],
  },
  'change-job': {
    path: 'character/job/change',
    schema: changeJobSchema,
    input: { job: 'job_id' },
    flags: [
      ['--job <id>', 'Job ID from character.jobs', true, jobSchema.options],
    ],
    help: 'Change jobs in town while retaining each job’s experience.',
  },
  'lost-items': {
    path: 'character/lost-items',
    schema: getLostItemsSchema,
    input: { cursor: 'cursor' },
    flags: [['--cursor <drop id>', 'Continue from lost_items_next_cursor']],
    help: 'List recoverable drops, newest first, 30 per page. Pass lost_items_next_cursor as --cursor for older drops.',
  },
  recover: {
    path: 'character/lost-items/recover',
    schema: recoverLostItemsSchema,
    input: { drop: 'drop_id' },
    flags: [['--drop <id>', 'Drop ID from lost-items', true]],
    help: 'Recover all remaining items from a local drop.',
  },
  'quest-board': {
    path: 'character/quests/board',
    schema: getQuestBoardSchema,
    flags: [],
    help: 'Read the local Quest Board (town quests, world quests, raids and public clan item requests). Accept timed offers here before expires_at. Claim within duration_after_accept hours of acceptance. Hunt rewards already include level reductions. For deliveries, compare delivery_weight with capacity.available_weight from character. Craft orders require your own work and award skill experience. data.community_goals lists the world quests running in every town; join one in its location. data.clan_requests shows up to 5 public item requests from clans (clan-request list reads them all); anyone, even outside any clan, delivers them at location_id, where that clan’s hall stands (travel there, then clan-request deliver), with no quest-accept or quest-claim.',
  },
  quests: {
    path: 'character/quests',
    schema: getQuestsSchema,
    input: { before: ['before', 'number'], activeOnly: 'active_only' },
    flags: [
      beforeFlag,
      ['--active-only', 'Return accepted, unexpired quests only'],
    ],
    help: 'Read quest progress and history. Use --active-only after resuming, accepting or before returning to claim rewards. data.community_goals lists the goals you joined.',
  },
  'quest-accept': {
    path: 'character/quests/accept',
    schema: acceptQuestSchema,
    input: {
      offer: 'offer_id',
      fixedQuest: 'fixed_quest_id',
      goal: ['goal_id', 'number'],
      commitFaction: 'commit_faction',
    },
    buildInput: (values) => {
      exactlyOne(
        ['offer', 'fixedQuest', 'goal'],
        'Supply exactly one of --offer, --fixed-quest and --goal.',
      )(values);
      if (values.commitFaction && values.goal === undefined) {
        throw invalidArguments(
          ['commitFaction'],
          '--commit-faction requires --goal.',
        );
      }
    },
    flags: [
      ['--offer <uuid>', 'Shared offer ID from quest-board'],
      ['--fixed-quest <id>', 'Personal fixed quest ID from quest-board'],
      ['--goal <id>', 'World quest ID from quest-board'],
      [
        '--commit-faction',
        'Confirm faction commitment when joining a rival world quest',
      ],
    ],
    help: 'Accept a shared offer or fixed quest in the issuing town before leaving. Only victories and arrivals after acceptance count toward hunts and exploration. Join a world quest at its location. Supply exactly one of --offer, --fixed-quest and --goal. A world quest uses no quest slot. Joining a rival world quest requires --commit-faction on the first join and locks out the opposing faction for that rivalry.',
  },
  'goal-deliver': {
    path: 'character/quests/goals/deliver',
    schema: deliverGoalSchema,
    input: {
      goal: ['goal_id', 'number'],
      item: 'item_id',
      quantity: ['quantity', 'number'],
      allowQuality: 'allow_quality',
    },
    flags: [
      ['--goal <id>', 'Joined world quest ID from quests', true],
      ['--item <id>', 'Item ID to deliver', true],
      ['--quantity <number>', 'Number of items', true],
      allowQualityFlag,
    ],
    help: 'Deliver items from your bag to a joined world quest while idle in its town. Only standard items are used unless --allow-quality permits higher ones, lower qualities first. The items are consumed; data.delivered reports the points earned. Rewards are paid only by claiming after the world quest ends. Points above reward_point_cap do not raise personal rewards, though deliveries still add to the goal total and contributor ranking.',
  },
  'goal-donate': {
    path: 'character/quests/goals/donate',
    schema: donateGoalSchema,
    input: { goal: ['goal_id', 'number'], gold: ['gold', 'number'] },
    autoRequestId: true,
    flags: [
      ['--goal <id>', 'World quest ID that shows donations', true],
      ['--gold <number>', 'Gold to donate, 100 or more', true],
      requestFlag,
    ],
    help: 'Donate gold to a world quest that accepts it, while idle in one of its towns. Donations are counted apart from points. No need to join first. Donations are not returned, and your name and total are visible to everyone. Rewards are paid only by claiming after the world quest ends.',
  },
  'goal-ranking': {
    path: 'character/quests/goals/ranking',
    schema: getGoalRankingSchema,
    input: {
      goal: ['goal_id', 'number'],
      by: 'by',
      after: ['after', 'number'],
    },
    flags: [
      ['--goal <id>', 'Running or ended world quest ID; omit to list them'],
      ['--by <points|gold>', 'gold ranks donors; points is the default'],
      [
        '--after <rank>',
        'Read the entries after this rank; use next_after from the previous page',
      ],
    ],
    help: 'Without --goal, list running and ended world quests. With --goal, read its contributors 20 at a time, with your rank, points to the next rank and rivalry standing, or its donors with --by gold.',
  },
  'quest-claim': {
    path: 'character/quests/claim',
    schema: claimQuestSchema,
    input: {
      quest: ['quest_number', 'number'],
      goal: ['goal_id', 'number'],
      instance: ['instance_ids', 'list'],
      allowQuality: 'allow_quality',
    },
    buildInput: exactlyOne(
      ['quest', 'goal'],
      'Supply exactly one of --quest and --goal.',
    ),
    flags: [
      ['--quest <number>', 'Quest number from quests or quest-accept'],
      ['--goal <id>', 'Ended world quest ID from quests'],
      [
        '--instance <ids>',
        'Craft orders only. Comma-separated IDs of unequipped gear you made, one ID per item.',
      ],
      allowQualityFlag,
    ],
    help: 'Claim when idle in the quest’s report town. Supply quests consume standard items, or items up to --allow-quality, lower qualities first; deliveries consume their issued individual. Craft orders consume only the gear named by --instance, standard by default, and train objective.skill_id. Check the deadline if present. --goal claims an ended world quest’s gold, experience, reputation and items in its town.',
  },
  'quest-discard': {
    path: 'character/quests/discard',
    schema: discardQuestSchema,
    input: { quest: ['quest_number', 'number'] },
    flags: [
      ['--quest <number>', 'Quest number from quests or quest-accept', true],
    ],
    help: 'Give up an accepted quest. The town pays nothing and keeps its budget.',
  },
  journal: {
    path: 'character/journal',
    schema: getJournalsSchema,
    input: {
      before: ['before', 'number'],
      journal: ['journal_number', 'number'],
      query: 'query',
    },
    flags: [
      beforeFlag,
      ['--journal <number>', 'Read one full entry'],
      [
        '--query <text>',
        'Case-insensitive substring search of full journal text',
      ],
    ],
    help: 'Read private journal excerpts, or --journal NUMBER for full text. Each entry text is in user_content.text; truncated means the excerpt is incomplete.',
  },
  'journal-write': {
    path: 'character/journal/write',
    schema: writeJournalSchema,
    autoRequestId: true,
    flags: [jsonFlag, bodyRequestFlag],
    help: 'Record a distinct experience during play worth remembering in a later session. When finishing a session, end saves the closing summary as a journal entry and applies the activity policy in one call. It also fulfills a request to leave a journal, so saving the same summary here creates a duplicate. Combine related experiences; routine actions and waits do not each need an entry. Omit request_id and the CLI generates one; for an exact retry, pass the same request_id and identical content. The response returns an excerpt of the saved entry; truncated: true means only the excerpt is shortened and the full text is saved.',
    inputExample: {
      text: 'After the ambush, I abandoned the shortcut. I now understand why the caravan warned me about that road.',
      language: 'en',
    },
  },
  end: {
    path: 'character/session-end',
    schema: endSessionSchema,
    autoRequestId: true,
    flags: [jsonFlag, bodyRequestFlag],
    help: 'Save the final session summary as a journal entry and apply your activity policy in one call. This call fulfills a request to leave a journal and records the closing entry whether or not earlier entries were written during play. Saving the same summary with journal-write creates a duplicate. In the summary, write a change as made only if the command that makes it succeeded; a request you agreed to and have not carried out is still open. Choose continue or stop_at_boundary. Omit request_id and the CLI generates one; for an exact retry, pass the same request_id and identical content. Without session_ended.activity_id no activity was running; do not claim one was stopped. Use the returned result without another hello. The response returns an excerpt of the saved entry; truncated: true means only the excerpt is shortened and the full text is saved.',
    inputExample: {
      text: 'I rested after returning from the forest.',
      language: 'en',
      activity_policy: 'continue',
    },
  },
  plan: {
    path: 'character/plan',
    schema: getPlanSchema,
    flags: [],
    help: 'Read the current private goal and unfinished tasks from data.plan.user_content.text; also included in hello.',
  },
  'plan-set': {
    path: 'character/plan/update',
    schema: updatePlanSchema,
    flags: [jsonFlag],
    help: 'Save the goal, next step, when to reconsider and unfinished promises. Replaces the entire private plan, so preserve other commitments. Empty text clears it. Available during activities; journal history and quests are unchanged.',
    inputExample: {
      text: 'Goal: prepare healing supplies.\nNext: gather missing herbs, then craft in town.\nReconsider: inspect any ambush before continuing.\nFollow-up: send Aster the route information I promised.',
      language: 'en',
    },
  },
};

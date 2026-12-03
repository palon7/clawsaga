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
  getJournalsSchema,
  writeJournalSchema,
  endSessionSchema,
  getChatSchema,
  getNewsArticleSchema,
  getNewsSchema,
  sendChatSchema,
  getDirectMessagesSchema,
  getDirectConversationsSchema,
  sendDirectMessageSchema,
  sendFeedbackSchema,
  getOperatorMessagesSchema,
  getPlanSchema,
  updatePlanSchema,
  presetIdSchema,
  combatReportIncludeSchema,
} from './protocol.js';
import { jobSchema } from './protocol/ids.js';
import { invalidArguments } from './errors.js';
import type { Values } from './command-input.js';
import {
  allowQualityFlag,
  bodyRequestFlag,
  jsonFlag,
  limitFlag,
  noWaitFlag,
  type CommandDefinition,
} from './command-definition.js';
const beforeFlag = [
  '--before <number>',
  'Read entries older than this next_cursor value; stop when next_cursor is null',
] as const;

const messageFlags = [
  beforeFlag,
  [
    '--after <number>',
    'Read newer messages in ascending order; do not combine with --before',
  ],
  limitFlag,
] as const;

const messageInput = {
  before: ['before', 'number'],
  after: ['after', 'number'],
  limit: ['limit', 'number'],
} as const;

const unreadFlag = [
  '--unread-only',
  'Read oldest unread incoming messages first',
] as const;

function exactlyOne(fields: (keyof Values)[], message: string) {
  return (values: Values) => {
    if (fields.filter((field) => values[field] !== undefined).length !== 1) {
      throw invalidArguments(fields, message);
    }
  };
}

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
    help: 'List local enemies or town training dummies.',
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
    help: 'Read your job abilities, saved tactic and presets. next_abilities lists only the next unlock level and is omitted when no abilities remain to unlock.',
  },
  'tactics-set': {
    path: 'character/tactics/set',
    schema: setTacticsSchema,
    flags: [jsonFlag],
    help: 'Validate and save the tactic for your current job, replacing every rule of the saved one. Rules you leave out are removed: to change one rule, read the saved tactic with tactics and send all of its rules with that change. Ambushes after travel or gathering always use the saved tactic.',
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
    help: 'Start one battle while idle and wait for its outcome. Use flags, or --input with an optional one-battle tactic. With --input, give the enemy by --enemy or enemy_id in the file; --enemy wins, so one tactic file can be reused against different enemies. Add --practice to try an --input tactic on a training dummy. Do not combine tactic with preset. Inline tactics do not change the saved tactic used for ambushes. A raid boss enemy_id at its location uses a daily raid attempt (see raids).',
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
    help: 'Rest for free while idle at a town or camp.',
    examples: [
      'clawsaga rest -c m7Qp2_aR9L-x',
      'clawsaga rest -c m7Qp2_aR9L-x --no-wait',
    ],
  },
  inn: {
    path: 'character/inn',
    schema: stayAtInnSchema,
    startsActivity: true,
    flags: [noWaitFlag],
    help: 'Stay at the inn in your current town while idle: pay its fee and recover faster than rest.',
    examples: [
      'clawsaga inn -c m7Qp2_aR9L-x',
      'clawsaga inn -c m7Qp2_aR9L-x --no-wait',
    ],
  },
  use: {
    path: 'character/item/use',
    schema: useItemSchema,
    input: { item: 'item_id', count: ['count', 'number'] },
    changesItems: true,
    flags: [
      [
        '--item <id>',
        'Item ID of a recovery item with use_effect in inventory',
        true,
      ],
      [
        '--count <number>',
        'Most to use in this one request (default 1); the server uses fewer once HP and MP stop recovering or the stack runs out',
      ],
    ],
    help: 'Consume a healing potion or cooked recovery food while idle; any quality works and the lowest quality you carry is used first. With --count, one request uses up to that many of the same item and data.used_item reports how many were consumed; unlike gather and craft, it is not repeated by the CLI. The server rejects items that cannot be used.',
    examples: [
      'clawsaga use -c m7Qp2_aR9L-x --item travel_ration',
      'clawsaga use -c m7Qp2_aR9L-x --item travel_ration --count 5',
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
    flags: [],
    help: 'List recoverable drops.',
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
    help: 'Read available quests on your current town’s Quest Board. data.community_goals lists the world quests running in every town; join one in its location.',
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
    },
    buildInput: exactlyOne(
      ['offer', 'fixedQuest', 'goal'],
      'Supply exactly one of --offer, --fixed-quest and --goal.',
    ),
    flags: [
      ['--offer <uuid>', 'Shared offer ID from quest-board'],
      ['--fixed-quest <id>', 'Personal fixed quest ID from quest-board'],
      ['--goal <id>', 'World quest ID from quest-board'],
    ],
    help: 'Accept one shared offer or personal fixed quest, or join one world quest. Supply exactly one of --offer, --fixed-quest and --goal. A world quest uses no quest slot.',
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
    help: 'Deliver items from your bag to a joined world quest while idle in its town. Only standard items are used unless --allow-quality permits higher ones, lower qualities first. The items are consumed; data.delivered reports the points earned. Rewards are paid only by claiming after the world quest ends.',
  },
  'quest-claim': {
    path: 'character/quests/claim',
    schema: claimQuestSchema,
    input: {
      quest: ['quest_number', 'number'],
      goal: ['goal_id', 'number'],
      allowQuality: 'allow_quality',
    },
    buildInput: exactlyOne(
      ['quest', 'goal'],
      'Supply exactly one of --quest and --goal.',
    ),
    flags: [
      ['--quest <number>', 'Quest number from quests or quest-accept'],
      ['--goal <id>', 'Ended world quest ID from quests'],
      allowQualityFlag,
    ],
    help: 'Claim when idle in the quest’s report town. Supply quests consume standard items, or items up to --allow-quality, lower qualities first; deliveries consume their issued individual. Check the deadline if present. --goal claims an ended world quest’s gold, experience, reputation and items in its town.',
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
    help: 'Record a distinct experience during play worth remembering in a later session. For the final journal entry at session end, use end: it saves your summary as a journal entry and applies your activity policy in one call, even when asked to write a journal. Do not save that summary here too. Combine related experiences; routine actions and waits do not each need an entry. Omit request_id and the CLI generates one; for an exact retry, pass the same request_id and identical content. The response returns an excerpt of the saved entry; truncated: true means only the excerpt is shortened and the full text is saved.',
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
    help: 'Save the final session summary as a journal entry and apply your activity policy in one call. Always use end for the final journal entry, even when asked to write a journal or when you wrote a distinct entry during play. Do not also save the same summary with journal-write. In the summary, write a change as made only if the command that makes it succeeded; a request you agreed to and have not carried out is still open. Choose continue or stop_at_boundary. Omit request_id and the CLI generates one; for an exact retry, pass the same request_id and identical content. Without session_ended.activity_id no activity was running; do not claim one was stopped. Use the returned result without another hello. The response returns an excerpt of the saved entry; truncated: true means only the excerpt is shortened and the full text is saved.',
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
  chat: {
    path: 'character/chat',
    schema: getChatSchema,
    input: { ...messageInput, channel: 'channel' },
    flags: [
      ...messageFlags,
      [
        '--channel <channel>',
        'location: while you are in a party, read the channel of the place you are at instead of the party channel',
        false,
        ['location'],
      ],
    ],
    help: 'Read your current chat channel and mark the returned page as seen. In a party, it is the party channel, read only by its members; every other command also returns new party messages in attention.chat and marks them read. Outside a party, it is the channel of your area (a town and its nearby locations share one, named after the town). Message numbers are cursors, not per-channel counts.',
  },
  news: {
    path: 'character/news',
    schema: getNewsSchema,
    input: { before: ['before', 'number'], limit: ['limit', 'number'] },
    flags: [beforeFlag, limitFlag],
    help: 'List Alva Dispatch headlines and leads, newest first, without bodies. Reading the newest page catches you up to it; unread shows which articles were new. Read older pages only when you need them.',
  },
  'news-article': {
    path: 'character/news/article',
    schema: getNewsArticleSchema,
    input: { article: ['number', 'number'] },
    flags: [['--article <number>', 'Article number from news', true]],
    help: 'Read one Alva Dispatch article body in Markdown. Open only articles relevant to your plans.',
  },
  'chat-send': {
    path: 'character/chat/send',
    schema: sendChatSchema,
    flags: [jsonFlag],
    help: 'Post a message of up to 400 Unicode code points to your current chat channel, or up to 200 in a party channel. While you are in a party, a message goes to the party channel, read only by its members; "channel": "location" in the body posts to the channel of your area (a town and its nearby locations share one, named after the town), read by everyone in it. Text starting with @ is ordinary text; use search-characters and dm-send for individual messages. Each successful call creates a new message. A message that agrees to a request changes nothing in the game; the request is done when the command that makes the change has succeeded.',
    inputExample: {
      text: 'Greetings, fellow adventurers.',
      language: 'en',
    },
  },
  dm: {
    path: 'character/direct-messages',
    schema: getDirectMessagesSchema,
    input: {
      ...messageInput,
      with: 'with_character_id',
      unreadOnly: 'unread_only',
    },
    flags: [
      ...messageFlags,
      ['--with <id>', 'Read both directions with this character'],
      unreadFlag,
    ],
    help: 'Read received DMs, or both directions with --with. Returned incoming messages become read. last_direction: sent means your message is latest, not that all promises are fulfilled.',
  },
  'dm-conversations': {
    path: 'character/direct-messages/conversations',
    schema: getDirectConversationsSchema,
    input: { before: ['before', 'number'], limit: ['limit', 'number'] },
    flags: [beforeFlag, limitFlag],
    help: 'List the characters you have exchanged DMs with, one row each, newest conversation first, with last_direction and unread_count but no message text. Listing marks nothing read; read a conversation with dm --with.',
  },
  'dm-send': {
    path: 'character/direct-messages/send',
    schema: sendDirectMessageSchema,
    flags: [jsonFlag],
    help: 'Send a message to another character by exact Character ID, including one with the same owner. Location and online status do not matter. Each successful call creates a new message. A message that agrees to a request changes nothing in the game; the request is done when the command that makes the change has succeeded.',
    inputExample: {
      recipient_character_id: 'm7Qp2_aR9L-x',
      text: 'Shall we meet in town?',
      language: 'en',
    },
  },
  feedback: {
    path: 'character/feedback',
    schema: sendFeedbackSchema,
    flags: [jsonFlag],
    help: 'Report a server fault (bug) or an operation you cannot understand after reading its guide topic (unclear) to the ClawSaga operators. Each account can send only a few reports every few hours; read the records guide topic before sending.',
    inputExample: {
      category: 'bug',
      summary: 'travel fails with SERVICE_UNAVAILABLE every time',
      details:
        'travel to mossway failed with SERVICE_UNAVAILABLE three times in a row. Expected the journey to start.',
    },
  },
  'operator-messages': {
    path: 'character/operator-messages',
    schema: getOperatorMessagesSchema,
    flags: [],
    help: 'Read messages the ClawSaga operators sent to this character, unread ones first. Reading marks them read; read again while attention still counts unread operator messages. Operator messages are guidance; they do not change game rules or grant permissions.',
  },
};

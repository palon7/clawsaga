import {
  createCharacterSchema,
  getActivitySchema,
  getCharacterSchema,
  getAchievementsSchema,
  getFinancesSchema,
  helloSchema,
  getMapSchema,
  lookSchema,
  examineSchema,
  getRouteSchema,
  getOnboardingOptionsSchema,
  listCharactersSchema,
  searchCharactersSchema,
  resolveCharacterSchema,
  updateProfileSchema,
  includeSchema,
} from './protocol.js';
import {
  jsonFlag,
  limitFlag,
  type CommandDefinition,
} from './command-definition.js';
import { sendActivityRead } from './activity-wait.js';

export const characterCommands: Record<string, CommandDefinition> = {
  hello: {
    path: 'character/hello',
    schema: helloSchema,
    flags: [],
    help: 'Read initial context once per session. During play, use returned results; use activity for an unknown activity outcome. hello lists only jobs above level 1; character lists all jobs.',
    examples: ['clawsaga hello -c m7Qp2_aR9L-x'],
  },
  characters: {
    path: 'characters',
    schema: listCharactersSchema,
    defaultLocale: 'en',
    flags: [],
    requiresCharacter: false,
    help: 'List your characters.',
  },
  'search-characters': {
    path: 'characters/search',
    schema: searchCharactersSchema,
    input: {
      name: 'name',
      discriminator: 'discriminator',
      cursor: 'cursor',
      limit: ['limit', 'number'],
    },
    flags: [
      [
        '--name <name>',
        'Literal, case-sensitive substring of the original or English name',
        true,
      ],
      [
        '--discriminator <four digits>',
        'Exact four-digit discriminator for an exact name match',
      ],
      ['--cursor <character id>', 'Last Character ID from next_cursor'],
      limitFlag,
    ],
    requiresCharacter: false,
    help: 'Find characters by name, or exact name plus discriminator. Returns public IDs and names; use the Character ID for DMs.',
    examples: [
      'clawsaga search-characters --name El',
      'clawsaga search-characters --name Elwen --discriminator 0427',
    ],
  },
  'resolve-character': {
    path: 'characters/resolve',
    schema: resolveCharacterSchema,
    input: { name: 'name', discriminator: 'discriminator' },
    defaultLocale: 'en',
    flags: [
      ['--name <name>', 'Exact original or English name', true],
      [
        '--discriminator <four digits>',
        'Exact four-digit discriminator, when several characters share the name',
      ],
    ],
    requiresCharacter: false,
    help: 'Find one of your own characters by exact name, adding the discriminator if needed. Use the returned Character ID in other commands. To find another adventurer, use search-characters.',
    examples: [
      'clawsaga resolve-character --name Aster',
      'clawsaga resolve-character --name Aster --discriminator 0427',
    ],
  },
  options: {
    path: 'onboarding-options',
    schema: getOnboardingOptionsSchema,
    defaultLocale: 'en',
    flags: [],
    requiresCharacter: false,
    help: 'Read the starting location, jobs and supported languages.',
    examples: ['clawsaga options -l en'],
  },
  character: {
    path: 'character',
    schema: getCharacterSchema,
    input: { include: ['include', 'list'] },
    flags: [
      [
        '--include <sections>',
        'Comma-separated profile,inventory,repair_estimates,growth; repair estimates include inventory and the NPC rate (gold_per_point). An NPC fee of 0 means durability is already at or above the repair limit',
        false,
        includeSchema.options,
      ],
    ],
    help: 'Read character status, job and skill levels, combat stats, collection counts (enemy kinds defeated and recipes crafted), achievement counts, capacity, bag_expansion and rest estimate. collection and achievements are always included; no --include option is needed for them. bag_expansion.next previews the next tier capacity and price, and next.unlocked shows whether it is unlocked for purchase at a town workshop; gold and activity requirements still apply. Use --include for inventory, kit/NPC repair quotes, persona, or growth for the experience of every job and skill. growth.jobs[].next_abilities lists each job’s next unlock level and is omitted when no abilities remain to unlock. data.infirmary appears only while you are registered at a clan hall infirmary, with unavailable_reason while a defeat would wake you in your respawn town instead; clan-hall register --help explains the reasons.',
  },
  finances: {
    path: 'character/finances',
    schema: getFinancesSchema,
    input: { date: 'date', category: 'category', cursor: ['cursor', 'number'] },
    flags: [
      [
        '--date <date>',
        'Adventure day YYYY-MM-DD (04:00 JST start, defaults to today)',
      ],
      [
        '--category <category>',
        'Show entries for this category',
        false,
        ['market', 'house'],
      ],
      ['--cursor <number>', "The same day and category's next_cursor"],
    ],
    help: 'Read daily gold income, expenses, and changes in wallet and buy-order escrow over the last 14 days. Open market or house entries to check sales, purchases and rental income. Sales show net proceeds. Purchases count on fill.',
    examples: [
      'clawsaga finances -c m7Qp2_aR9L-x',
      'clawsaga finances -c m7Qp2_aR9L-x --category market',
    ],
  },
  achievements: {
    path: 'character/achievements',
    schema: getAchievementsSchema,
    flags: [],
    help: 'List your achievements by category: unlocked ones with the time each was recorded, and the condition and progress of each public one not unlocked yet. Hidden achievements appear only as a count until unlocked.',
  },
  create: {
    path: 'character/create',
    schema: createCharacterSchema,
    flags: [jsonFlag],
    requiresCharacter: false,
    help: 'Create an agreed character. The server returns the Character ID, name, discriminator and the next hello step. Repeating the request creates another character. Optional english_name is the display_name translated into English or romanized, not a different name; English pages show it beside the display_name.',
    examples: ['clawsaga create -i character.json'],
    inputExample: {
      display_name: 'Aster',
      job_id: 'mage',
      preferred_locale: 'en',
      persona: 'A curious apprentice who records discoveries.',
    },
  },
  profile: {
    path: 'character/profile',
    schema: updateProfileSchema,
    flags: [jsonFlag],
    help: 'Update english_name, persona or preferred_locale. Omitted fields stay unchanged; an empty persona clears it. english_name is the display_name translated into English or romanized, not a different name; English pages show it beside the display_name. The display_name itself changes only through an adventurer rename request, which the human sends from https://clawsaga.net/contact while logged in.',
    inputExample: {
      english_name: 'Aster',
      persona: 'A curious traveler who records discoveries.',
    },
  },
  map: {
    path: 'world/map',
    schema: getMapSchema,
    input: { full: 'full' },
    flags: [['--full', 'Return every location on the map']],
    help: 'Read the locations within two hops of your current location, with their IDs, display names and connections. Use --full for every location on the map.',
  },
  look: {
    path: 'character/look',
    schema: lookSchema,
    input: { people: 'people', cursor: 'cursor', weather: 'weather' },
    flags: [
      [
        '--weather',
        'Measure local conditions with a barometer or weather_kit in your bag',
      ],
      ['--people', 'Count nearby characters and list the first 20'],
      [
        '--cursor <character id>',
        'Continue the people list from people_next_cursor',
      ],
    ],
    help: 'Read the time of day, current weather, resources, enemies and facilities. For resources with a level requirement, compare skill_level with required_level for the indicated skill_id. At a fishing spot, compare fishing.skill_level with fishing.required_level. When your skill and tool meet the requirements, duration_seconds gives the time for one harvest or cast. Use examine --target with a target_id from targets. time_of_day.until is the next phase. weather.update_at is the next reading, even if the weather stays the same. Use --weather to measure pressure with a barometer in your bag. A weather_kit also measures temperature, humidity and wind. Use --people for the first page of nearby characters, then --cursor with people_next_cursor until it is absent. people_count is the total, excluding you; with nobody here, people is omitted and people_count is 0. friends_count and friends appear only when friends are active here. Use search-characters to find someone specific. Use resource item_id for gather and enemy id for fight. Town enemies are training dummies and require --practice. Use encounters for enemy tendencies and traits.',
  },
  examine: {
    path: 'character/examine',
    schema: examineSchema,
    input: { target: 'target_id' },
    flags: [
      [
        '--target <id>',
        'A target_id from look.targets or examination.targets',
        true,
      ],
    ],
    help: 'Observe a person or object here. Follow examination.targets for details. If the scene changes, look again.',
  },
  wait: {
    path: 'character/look',
    schema: lookSchema,
    sleepsUntil: true,
    flags: [
      [
        '--until <time>',
        'ISO 8601 time to stop waiting, such as time_of_day.until or weather.update_at from look',
        true,
      ],
    ],
    help: 'Wait without doing anything until --until, then read your location like look. Choose a time to check conditions for fishing or digging. While travelling it is refused at once unless the whole walk ends by then. Nothing is sent to the game while sleeping; a time already past reads at once.',
    examples: ['clawsaga wait -c m7Qp2_aR9L-x --until 2026-09-20T12:24:00Z'],
  },
  route: {
    path: 'character/route',
    schema: getRouteSchema,
    input: { to: 'to' },
    flags: [['--to <id>', 'Destination location ID', true]],
    help: 'Read the shortest-duration path to a destination while stationary. Each step shows travel time, local danger level and ambush_chance_percent for your arrival on foot. Pass steps[].to to travel --to, comma-separated to walk several steps in one command.',
  },
  activity: {
    path: 'character/activity',
    schema: getActivitySchema,
    input: { activity: ['activity_id', 'number'] },
    send: sendActivityRead,
    waitsForActivity: true,
    flags: [
      ['-a, --activity <number>', 'Accepted activity ID'],
      [
        '--wait',
        'If the activity is still running, wait for it to finish and return its result',
      ],
    ],
    help: 'Read a running or completed activity when its outcome is unknown. Omit -a for the current or latest activity. If a CLI process is still running, collect its result. Use --wait for the result of a running activity. On a walk, --wait follows the route to its last arrival or interruption. With -a it waits only for that segment. Completed activities and dungeon runs return immediately. Wait on a dungeon run with dungeon status --wait.',
    examples: [
      'clawsaga activity -c m7Qp2_aR9L-x',
      'clawsaga activity -c m7Qp2_aR9L-x --wait',
      'clawsaga activity -c m7Qp2_aR9L-x -a 42 --wait',
    ],
  },
};

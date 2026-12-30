import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import type { AgentGameResponse } from './protocol.js';
import { initial, stubInvoke } from './test-responses.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';
import { gameCommands } from './command-registry.js';
import { responseDataKeys } from './response-data-keys.generated.js';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('uses the chosen local target for examine', async () => {
  const invoke = stubInvoke(initial);
  await execute(
    ['examine', '-c', 'Reader000000', '--target', 'accord'],
    vi.fn(),
  );
  expect(invoke).toHaveBeenCalledWith('character/examine', {
    character_id: 'Reader000000',
    target_id: 'accord',
  });
});

it('requires an explicit repair method and sends that choice without fallback', async () => {
  const invoke = stubInvoke(initial);

  const args = ['repair', '-c', 'Maker0000000', '--instance', 'k3v9q2m7xa'];

  await expect(execute(args, vi.fn())).rejects.toMatchObject({
    code: 'INVALID_ARGUMENTS',
  });
  expect(invoke).not.toHaveBeenCalled();

  for (const method of ['kit', 'npc']) {
    await execute([...args, '--method', method], vi.fn());
    expect(invoke).toHaveBeenLastCalledWith('character/equipment/repair', {
      character_id: 'Maker0000000',
      instance_id: args[4],
      method,
    });
  }
});

it('uses one selected origin for authorization and game commands, with explicit arguments taking priority', async () => {
  const origins: string[] = [];
  vi.spyOn(GameClient.prototype, 'login').mockImplementation(function (
    this: GameClient,
  ) {
    origins.push(this.origin);

    return Promise.resolve({
      ok: true,
      authenticated: false,
      verification_uri: `${this.origin}/oauth/device?user_code=ABCD1234`,
      user_code: 'ABCD1234',
      expires_in_seconds: 1800,
      message: '',
    });
  });
  vi.spyOn(GameClient.prototype, 'invoke').mockImplementation(function (
    this: GameClient,
  ) {
    origins.push(this.origin);

    return Promise.resolve(initial);
  });

  vi.stubEnv('CLAWSAGA_SERVER', undefined);
  await execute(['characters'], vi.fn());
  vi.stubEnv('CLAWSAGA_SERVER', 'http://localhost:3000');
  await execute(['auth', 'login'], vi.fn());
  await execute(['characters'], vi.fn());
  await execute(['characters', '-s', 'http://127.0.0.1:3000'], vi.fn());

  expect(origins).toEqual([
    'https://clawsaga.net',
    'http://localhost:3000',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);

  for (const value of ['', 'not a URL', 'http://clawsaga.net']) {
    vi.stubEnv('CLAWSAGA_SERVER', value);
    await expect(execute(['characters'], vi.fn())).rejects.toMatchObject({
      code: 'INVALID_SERVER',
    });
  }

  expect(origins).toHaveLength(4);
});

it('accepts a reusable one-battle tactic file with --enemy and --practice, and rejects fight inputs the CLI cannot build', async () => {
  const invoke = stubInvoke(initial);

  const tactic = {
    rules: [
      {
        conditions: [{ kind: 'enemy_recovering' }],
        action: { kind: 'attack' },
      },
    ],
    potion_limit: 0,
  };

  vi.mocked(readFile).mockResolvedValue(
    JSON.stringify({ enemy_id: 'wolf', tactic }),
  );
  await execute(
    ['fight', '-c', 'Traveler0000', '--input', 'fight.json', '--no-wait'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('character/combat/start', {
    character_id: 'Traveler0000',
    enemy_id: 'wolf',
    tactic,
  });

  vi.mocked(readFile).mockResolvedValue(JSON.stringify({ tactic }));
  await execute(
    [
      'fight',
      '-c',
      'Traveler0000',
      '--input',
      'fight.json',
      '--enemy',
      'boar',
      '--no-wait',
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('character/combat/start', {
    character_id: 'Traveler0000',
    enemy_id: 'boar',
    tactic,
  });

  await execute(
    [
      'fight',
      '-c',
      'Traveler0000',
      '--input',
      'fight.json',
      '--enemy',
      'training_dummy',
      '--practice',
      '--no-wait',
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('character/combat/start', {
    character_id: 'Traveler0000',
    enemy_id: 'training_dummy',
    tactic,
    practice: true,
  });

  await expect(
    execute(
      [
        'fight',
        '-c',
        'Traveler0000',
        '--input',
        'fight.json',
        '--enemy',
        'boar',
        '--preset',
        'safe',
      ],
      vi.fn(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_ARGUMENTS' });

  await expect(
    execute(['fight', '-c', 'Traveler0000', '--input', 'fight.json'], vi.fn()),
  ).rejects.toMatchObject({ code: 'INVALID_ARGUMENTS' });
  expect(invoke).toHaveBeenCalledTimes(3);
});

it('resolves a named character to a Character ID without -c or a JSON body', async () => {
  const invoke = stubInvoke(initial);

  await execute(['resolve-character', '--name', 'Aster'], vi.fn());
  expect(invoke).toHaveBeenCalledWith('characters/resolve', {
    locale: 'en',
    name: 'Aster',
  });

  await execute(
    ['resolve-character', '--name', 'Aster', '--discriminator', '0427'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('characters/resolve', {
    locale: 'en',
    name: 'Aster',
    discriminator: '0427',
  });
});

it('keeps English help available without authorization and separates content language', async () => {
  vi.stubEnv('CLAWSAGA_SERVER', undefined);
  expect(await execute([], vi.fn())).toMatchObject({
    ok: true,
    help: {
      command: 'clawsaga',
      commands: expect.arrayContaining([
        expect.objectContaining({ name: 'hello' }),
      ]),
    },
  });

  const help = await execute(['hello', '--help'], vi.fn());
  expect(help).toMatchObject({
    ok: true,
    help: {
      command: 'clawsaga hello',
      usage: 'clawsaga hello -c <id> [options]',
      options: expect.arrayContaining([
        expect.objectContaining({
          flags: '-c, --character <id>',
          required: true,
        }),
      ]),
    },
  });
  expect(help).not.toHaveProperty('input_schema');

  expect(await execute(['schema', 'hello'], vi.fn())).toMatchObject({
    input_kind: 'api_request',
    input_schema: { required: ['character_id'] },
  });

  const invoke = stubInvoke(initial);

  await execute(
    ['hello', '-s', 'https://example.com', '-c', 'Traveler0000', '-l', 'ja'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('character/hello', {
    character_id: 'Traveler0000',
    locale: 'ja',
  });
});

// The keys are generated from the server's schemas outside this package, so a
// command added here without regenerating them would have none to show. A
// command whose response carries no data has an empty list of its own.
it('has generated response data keys for every game command', () => {
  for (const name of Object.keys(gameCommands)) {
    expect(responseDataKeys, name).toHaveProperty([name]);
  }
});

it('points feature command and group help at the matching guide topic', async () => {
  const cases: readonly [string[], string | undefined][] = [
    [['party', '--help'], 'clawsaga guide --topic dungeons'],
    [['dungeon', 'enter', '--help'], 'clawsaga guide --topic dungeons'],
    [['market-sell', '--help'], 'clawsaga guide --topic storage-markets'],
    [['repair', '--help'], 'clawsaga guide --topic durability-repair'],
    [['tactics-set', '--help'], 'clawsaga guide --topic tactics'],
    [['characters', '--help'], undefined],
  ];

  for (const [args, expected] of cases) {
    const { help } = (await execute(args, vi.fn())) as unknown as {
      help: { guide?: string };
    };

    expect(help.guide, args.join(' ')).toBe(expected);
  }
});

it('generates structured help examples from the command definitions without authorization', async () => {
  const createHelp = (await execute(
    ['create', '--help'],
    vi.fn(),
  )) as unknown as {
    help: {
      usage: string;
      examples: string[];
      input_example: Record<string, unknown>;
      options: { flags: string; required: boolean; choices?: string[] }[];
    };
  };

  expect(createHelp.help.usage).toBe('clawsaga create -i <file> [options]');
  expect(createHelp.help.examples).toContain(
    'clawsaga create -i character.json',
  );
  expect(createHelp.help.input_example).toMatchObject({
    preferred_locale: 'en',
  });
  expect(createHelp.help.options).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        flags: '-c, --character <id>',
        required: false,
      }),
      expect.objectContaining({
        flags: '-l, --content-language <language>',
        choices: ['ja', 'en'],
      }),
    ]),
  );

  const schema = await execute(['schema', 'create'], vi.fn());
  expect(schema).toMatchObject({
    input_kind: 'json_body',
    input_schema: { required: expect.arrayContaining(['preferred_locale']) },
  });

  const routeHelp = (await execute(
    ['route', '--help'],
    vi.fn(),
  )) as unknown as { help: { usage: string } };

  expect(routeHelp.help.usage).toBe(
    'clawsaga route -c <id> --to <id> [options]',
  );
});

it('emits no upper limit in any command schema', async () => {
  for (const name of Object.keys(gameCommands)) {
    const result = await execute(['schema', ...name.split(' ')], vi.fn());
    const schema = JSON.stringify(result);
    expect(schema, name).not.toMatch(/"maxLength"|"maxItems"/);
    for (const match of schema.matchAll(/"maximum":(\d+)/g)) {
      expect(Number(match[1]), name).toBe(Number.MAX_SAFE_INTEGER);
    }
  }
});

it('passes a Character ID that begins with a dash without treating it as an option', async () => {
  const invoke = stubInvoke(initial);

  await execute(['hello', '-c', '-AbC123xyz_9'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/hello', {
    character_id: '-AbC123xyz_9',
  });
});

// An unquoted `profile,inventory` in PowerShell can arrive as `profile inventory`.
it.each(['profile,inventory', 'profile inventory'])(
  'splits include sections in %j',
  async (sections) => {
    const invoke = stubInvoke(initial);

    await execute(
      ['character', '-c', 'Aster0000000', '--include', sections],
      vi.fn(),
    );

    expect(invoke).toHaveBeenLastCalledWith('character', {
      character_id: 'Aster0000000',
      include: ['profile', 'inventory'],
    });
  },
);

it('rejects include sections with a trailing comma before sending', async () => {
  const invoke = stubInvoke(initial);

  await expect(
    execute(
      ['character', '-c', 'Aster0000000', '--include', 'profile,'],
      vi.fn(),
    ),
  ).rejects.toMatchObject({
    code: 'INVALID_ARGUMENTS',
    detail: { fields: ['include'] },
  });
  expect(invoke).not.toHaveBeenCalled();
});

it('maps bag-expand --tier to the tier to buy', async () => {
  const invoke = stubInvoke(initial);

  await execute(['bag-expand', '-c', 'Traveler0000', '--tier', '2'], vi.fn());

  expect(invoke).toHaveBeenCalledWith('character/bag/expand', {
    character_id: 'Traveler0000',
    tier: 2,
  });
});

it('maps stack and individual discard flags', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    ['discard', '-c', 'Traveler0000', '--item', 'wolf_meat', '--quantity', '2'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('character/item/discard', {
    character_id: 'Traveler0000',
    target: { kind: 'stack', item_id: 'wolf_meat', quantity: 2 },
  });

  invoke.mockClear();
  const instance = 'k3v9q2m7xa';
  await execute(
    ['discard', '-c', 'Traveler0000', '--instance', instance],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('character/item/discard', {
    character_id: 'Traveler0000',
    target: {
      kind: 'individual',
      instance_id: instance,
    },
  });
});

it('returns the parser reason and command-specific help without sending a request', async () => {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');
  for (const [args, reason, usage] of [
    [
      [
        'equip',
        '-c',
        'Traveler0000',
        '--instance',
        'k3v9q2m7xa',
        '--item',
        'iron_sword',
      ],
      "unknown option '--item'",
      'clawsaga equip',
    ],
    [
      ['equip', '--instance'],
      "option '--instance <id>' argument missing",
      'clawsaga equip',
    ],
    [['characters', 'unexpected'], 'too many arguments', 'clawsaga characters'],
    [['schema'], 'missing required argument', 'clawsaga schema'],
    [['guide', '--topic'], 'argument missing', 'clawsaga guide'],
    [['resume', '--unknown'], 'unknown option', 'clawsaga resume'],
    [
      ['auth', 'login', '--input', 'settings.json'],
      "unknown option '--input'",
      'clawsaga auth login',
    ],
    [
      ['hello', '-c', 'Traveler0000', '--content-language', 'fr'],
      "argument 'fr' is invalid",
      'clawsaga',
    ],
    [['report'], "Required option '-c, --character <id>'", 'clawsaga report'],
  ] as const) {
    await expect(execute([...args], vi.fn())).rejects.toMatchObject({
      code: 'INVALID_ARGUMENTS',
      detail: {
        message: expect.stringContaining(reason),
        help_command: `${usage} --help`,
      },
    });
  }

  await expect(
    execute(['equip', '--item', 'iron_sword'], vi.fn()),
  ).rejects.toMatchObject({
    detail: { help_command: 'clawsaga equip --help' },
  });

  expect(invoke).not.toHaveBeenCalled();
});

it.each([
  [['claim-quest', '--help'], 'claim-quest', 'clawsaga --help'],
  [['item', '--help'], 'item', 'clawsaga --help'],
  [['house', 'unknown', '--help'], 'unknown', 'clawsaga house --help'],
  [['gathr'], "gathr'\n(Did you mean gather?)", 'clawsaga --help'],
  [['house', 'bild'], "bild'\n(Did you mean build?)", 'clawsaga house --help'],
  [['auth', 'unknown', '--help'], 'unknown', 'clawsaga auth --help'],
  [
    ['-c', 'Traveler0000', 'claim-quest', '--help'],
    'claim-quest',
    'clawsaga --help',
  ],
] as const)(
  'rejects unknown commands with help: %j',
  async (args, name, help) => {
    const invoke = vi.spyOn(GameClient.prototype, 'invoke');

    await expect(execute([...args], vi.fn())).rejects.toMatchObject({
      code: 'INVALID_ARGUMENTS',
      detail: {
        message: expect.stringContaining(`unknown command '${name}`),
        help_command: help,
      },
    });
    expect(invoke).not.toHaveBeenCalled();
  },
);

it.each([
  [['sell-item'], 'market-sell'],
  [['start-combat'], 'fight'],
  [['clan', 'kick'], 'clan leave'],
  [['get_house'], 'house status'],
  [['give-up'], 'quest-discard'],
] as const)(
  'names the commands that fit an unknown one: %j',
  async (args, name) => {
    await expect(execute([...args], vi.fn())).rejects.toMatchObject({
      detail: {
        commands: expect.arrayContaining([expect.objectContaining({ name })]),
      },
    });
  },
);

it.each([
  [[], 'clawsaga'],
  [['house'], 'clawsaga house'],
  [['--help'], 'clawsaga'],
  [['house', '--help'], 'clawsaga house'],
  [['auth', '--help'], 'clawsaga auth'],
  [['quest-claim', '--help'], 'clawsaga quest-claim'],
] as const)('preserves valid help: %j', async (args, command) => {
  await expect(execute([...args], vi.fn())).resolves.toMatchObject({
    ok: true,
    help: { command },
  });
});

it('adds the character and locale flags to a JSON body, which leaves them out of its schema', async () => {
  const invoke = stubInvoke(initial);

  vi.mocked(readFile).mockResolvedValue(
    JSON.stringify({ category: 'lore', title: 'Coal prices', body: 'Cheap.' }),
  );
  await execute(
    ['board-create', '-i', 'body.json', '-l', 'ja', '-c', 'Traveler0000'],
    vi.fn(),
  );

  expect(invoke.mock.lastCall?.[1]).toMatchObject({
    locale: 'ja',
    character_id: 'Traveler0000',
  });

  const schema = (await execute(
    ['schema', 'board-create'],
    vi.fn(),
  )) as unknown as { input_schema: { properties: object } };

  expect(schema.input_schema.properties).not.toHaveProperty('character_id');
  expect(schema.input_schema.properties).not.toHaveProperty('locale');
});

it('accepts a shared offer or a fixed quest and requires exactly one source', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    [
      'quest-accept',
      '-c',
      'Traveler0000',
      '--offer',
      '11111111-1111-4111-8111-111111111111',
    ],
    vi.fn(),
  );
  expect(invoke).toHaveBeenCalledWith('character/quests/accept', {
    character_id: 'Traveler0000',
    offer_id: '11111111-1111-4111-8111-111111111111',
  });

  await execute(
    [
      'quest-accept',
      '-c',
      'Traveler0000',
      '--fixed-quest',
      'nina_selene_letter',
    ],
    vi.fn(),
  );
  expect(invoke).toHaveBeenLastCalledWith('character/quests/accept', {
    character_id: 'Traveler0000',
    fixed_quest_id: 'nina_selene_letter',
  });

  await execute(['quest-accept', '-c', 'Traveler0000', '--goal', '3'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/quests/accept', {
    character_id: 'Traveler0000',
    goal_id: 3,
  });

  await execute(
    ['quest-accept', '-c', 'Traveler0000', '--goal', '3', '--commit-faction'],
    vi.fn(),
  );
  expect(invoke).toHaveBeenLastCalledWith('character/quests/accept', {
    character_id: 'Traveler0000',
    goal_id: 3,
    commit_faction: true,
  });

  await execute(['goal-ranking', '-c', 'Traveler0000', '--goal', '3'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/quests/goals/ranking', {
    character_id: 'Traveler0000',
    goal_id: 3,
  });

  for (const flags of [
    [],
    [
      '--offer',
      '11111111-1111-4111-8111-111111111111',
      '--fixed-quest',
      'nina_selene_letter',
    ],
    ['--fixed-quest', 'nina_selene_letter', '--goal', '3'],
    ['--fixed-quest', 'nina_selene_letter', '--commit-faction'],
  ]) {
    await expect(
      execute(['quest-accept', '-c', 'Traveler0000', ...flags], vi.fn()),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENTS' });
  }

  expect(invoke).toHaveBeenCalledTimes(5);
});

it('specifies the individual equipment to consume on a craft order', async () => {
  const invoke = stubInvoke(initial);
  await execute(
    [
      'quest-claim',
      '-c',
      'Traveler0000',
      '--quest',
      '5',
      '--instance',
      'ab12345678,cd12345678',
      '--allow-quality',
      'fine',
    ],
    vi.fn(),
  );
  expect(invoke).toHaveBeenCalledWith('character/quests/claim', {
    character_id: 'Traveler0000',
    quest_number: 5,
    instance_ids: ['ab12345678', 'cd12345678'],
    allow_quality: 'fine',
  });
});

it('claims a quest or an ended world quest and requires exactly one', async () => {
  const invoke = stubInvoke(initial);

  await execute(['quest-claim', '-c', 'Traveler0000', '--quest', '4'], vi.fn());
  expect(invoke).toHaveBeenCalledWith('character/quests/claim', {
    character_id: 'Traveler0000',
    quest_number: 4,
  });

  await execute(['quest-claim', '-c', 'Traveler0000', '--goal', '3'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/quests/claim', {
    character_id: 'Traveler0000',
    goal_id: 3,
  });

  for (const flags of [[], ['--quest', '4', '--goal', '3']]) {
    await expect(
      execute(['quest-claim', '-c', 'Traveler0000', ...flags], vi.fn()),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENTS' });
  }

  expect(invoke).toHaveBeenCalledTimes(2);
});

it('passes item IDs to the server, including definitions unknown to this CLI', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    ['use', '-c', 'Traveler0000', '--item', 'future_tonic'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('character/item/use', {
    character_id: 'Traveler0000',
    item_id: 'future_tonic',
  });
});

it('sends use --count as one request and does not repeat it', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    ['use', '-c', 'Traveler0000', '--item', 'wolf_jerky', '--count', '5'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenLastCalledWith('character/item/use', {
    character_id: 'Traveler0000',
    item_id: 'wolf_jerky',
    count: 5,
  });
});

it('reads the server changelog without a character', async () => {
  const read = vi
    .spyOn(GameClient.prototype, 'readDocument')
    .mockResolvedValue({
      locale: 'en',
      changelog: { entries: [], next_cursor: null },
    });

  expect(await execute(['changelog'], vi.fn())).toMatchObject({
    locale: 'en',
    changelog: { entries: [], next_cursor: null },
  });

  expect(read).toHaveBeenCalledWith('changelog?locale=en', expect.anything());
});

it('adds announcement notices to hello only', async () => {
  const hello: AgentGameResponse = {
    ...initial,
    data: {
      ...initial.data,
      announcement: {
        body: 'Maintenance on Friday.',
        updated_at: '2026-09-18T00:00:00.000Z',
      },
    },
  };

  stubInvoke(hello);
  expect(await execute(['hello', '-c', 'Traveler0000'], vi.fn())).toMatchObject(
    { hints: [{ note: expect.stringContaining('Maintenance on Friday.') }] },
  );

  expect(await execute(['characters'], vi.fn())).toEqual(hello);
});

// Words from other games that no command name has.
it.each([
  ['sell item', 'market-sell'],
  ['guild invite', 'clan invite'],
  ['mail a gift', 'gifts'],
  ['wait until night', 'wait'],
  // Commands outside the registry of game commands.
  ['heraldic charge images', 'crest charges'],
  ['release notes', 'changelog'],
])('returns the command for %j with the guide search', async (query, name) => {
  vi.spyOn(GameClient.prototype, 'readDocument').mockResolvedValue({
    guide: { matches: [], truncated: false },
  });

  expect(await execute(['guide', '--query', query], vi.fn())).toMatchObject({
    commands: expect.arrayContaining([expect.objectContaining({ name })]),
    guide: { matches: [] },
  });
});

it('reads the guide index, one topic or a search from the document route', async () => {
  const read = vi
    .spyOn(GameClient.prototype, 'readDocument')
    .mockResolvedValue({ guide: { topics: [] } });

  await execute(['guide'], vi.fn());
  expect(read).toHaveBeenLastCalledWith('guide', expect.anything());

  await execute(['guide', '--topic', 'overview'], vi.fn());
  expect(read).toHaveBeenLastCalledWith(
    'guide?topic=overview',
    expect.anything(),
  );

  await execute(['guide', '--query', 'ambush|potion'], vi.fn());
  expect(read).toHaveBeenLastCalledWith(
    'guide?query=ambush%7Cpotion',
    expect.anything(),
  );

  await execute(['guide', '--query', 'shop', 'location'], vi.fn());
  expect(read).toHaveBeenLastCalledWith(
    'guide?query=shop+location',
    expect.anything(),
  );

  expect(await execute(['guide', '--help'], vi.fn())).toMatchObject({
    ok: true,
    help: {
      command: 'clawsaga guide',
      options: expect.arrayContaining([
        expect.objectContaining({ flags: '--topic <topic>' }),
        expect.objectContaining({ flags: '--query <words...>' }),
      ]),
    },
  });
});

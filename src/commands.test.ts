import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';
import { initial, stubInvoke } from './test-responses.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';
import { gameCommands } from './command-registry.js';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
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
// command added here without regenerating them would show an empty list.
it('lists the response data keys of every game command in its help', async () => {
  for (const name of Object.keys(gameCommands)) {
    const { help } = (await execute(
      [...name.split(' '), '--help'],
      vi.fn(),
    )) as unknown as { help: { data_keys: string[] } };

    expect(help.data_keys, name).not.toEqual([]);
  }

  expect(await execute(['quest-board', '--help'], vi.fn())).toMatchObject({
    help: {
      data_keys: [
        'quest_board',
        'quest_board_budget',
        'community_goals',
        'raids',
      ],
    },
  });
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

it('parses every structured help command example with a fake client', async () => {
  const failure: AgentGameResponse = {
    ok: false,
    schema_version: agentSchemaVersion,
    server_time: '2026-09-20T00:00:00.000Z',
    data: {},
    error: { message: 'Fixture response.' },
  };

  const invoke = stubInvoke(failure);

  const program = (await execute([], vi.fn())) as unknown as {
    help: { commands: { name: string }[] };
  };

  const special = new Set([
    'update',
    'guide [--topic <topic>] [--query <words...>]',
    'resume',
    'changelog',
    'schema <command>',
    'auth login',
    'crest charges',
  ]);

  let checked = 0;

  // A group's help lists its subcommands, which this loop then visits.
  const listed = [...program.help.commands];
  for (const { name } of listed) {
    if (special.has(name)) continue;
    const result = (await execute(
      [...name.split(' '), '--help'],
      vi.fn(),
    )) as unknown as {
      help: {
        examples: string[];
        input_example?: Record<string, unknown>;
        commands?: { name: string }[];
      };
    };

    listed.push(...(result.help.commands ?? []));

    for (const example of result.help.examples) {
      expect(example.startsWith('clawsaga ')).toBe(true);
      if (result.help.input_example) {
        vi.mocked(readFile).mockResolvedValue(
          JSON.stringify(result.help.input_example),
        );
      }

      await execute(shellArguments(example), vi.fn());
      checked += 1;
    }
  }

  expect(checked).toBeGreaterThan(0);
  expect(invoke).toHaveBeenCalledTimes(checked);
});

// Help examples are written to be pasted into a shell, so a quoted argument
// arrives as one argument without its quotes. Strip those quoting forms before
// running them.
function shellArguments(example: string) {
  const words = example.slice('clawsaga '.length).match(/'[^']*'|"[^"]*"|\S+/g);

  return (words ?? []).map((word) =>
    /^(['"]).*\1$/.test(word) ? word.slice(1, -1) : word,
  );
}

it('passes a Character ID that begins with a dash without treating it as an option', async () => {
  const invoke = stubInvoke(initial);

  await execute(['hello', '-c', '-AbC123xyz_9'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/hello', {
    character_id: '-AbC123xyz_9',
  });
});

it('accepts comma-separated include sections', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    ['character', '-c', 'Aster0000000', '--include', 'profile,inventory'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenLastCalledWith('character', {
    character_id: 'Aster0000000',
    include: ['profile', 'inventory'],
  });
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

it('sends a value outside the documented enum to the server instead of rejecting it locally', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    [
      'fight',
      '-c',
      'Aster0000000',
      '--enemy',
      'wolf',
      '--preset',
      'reckless',
      '--no-wait',
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('character/combat/start', {
    character_id: 'Aster0000000',
    enemy_id: 'wolf',
    preset: 'reckless',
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

it('sends JSON examples with the character and locale flags added to the body', async () => {
  const invoke = stubInvoke(initial);

  const program = (await execute([], vi.fn())) as unknown as {
    help: { commands: { name: string }[] };
  };

  const special = new Set([
    'guide [--topic <topic>] [--query <words...>]',
    'resume',
    'changelog',
    'schema <command>',
    'auth login',
  ]);

  let checked = 0;

  // A group's help lists its subcommands, which this loop then visits.
  const listed = [...program.help.commands];
  for (const { name } of listed) {
    if (special.has(name)) continue;
    const words = name.split(' ');
    const help = (await execute([...words, '--help'], vi.fn())) as unknown as {
      help: {
        usage: string;
        input_example?: Record<string, unknown>;
        commands?: { name: string }[];
      };
    };

    listed.push(...(help.help.commands ?? []));
    const inputExample = help.help.input_example;
    if (!inputExample) continue;
    vi.mocked(readFile).mockResolvedValue(JSON.stringify(inputExample));
    const args = [...words, '-i', 'body.json', '-l', 'ja'];
    if (name === 'fight') args.push('--no-wait');
    if (help.help.usage.includes('-c <id>')) args.push('-c', 'Traveler0000');
    await execute(args, vi.fn());

    expect(invoke.mock.lastCall?.[1]).toMatchObject({
      locale: 'ja',
      ...(help.help.usage.includes('-c <id>')
        ? { character_id: 'Traveler0000' }
        : {}),
    });

    const schema = (await execute(
      ['schema', ...words],
      vi.fn(),
    )) as unknown as {
      input_kind: string;
      input_schema: { properties: object };
    };

    expect(schema.input_kind).toBe('json_body');
    expect(schema.input_schema.properties).not.toHaveProperty('character_id');
    expect(schema.input_schema.properties).not.toHaveProperty('locale');
    checked += 1;
  }

  expect(checked).toBeGreaterThan(0);
});

it('sends map scope, look people and route or travel destinations', async () => {
  const invoke = stubInvoke(initial);

  await execute(['map', '-c', 'Traveler0000', '--full'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('world/map', {
    character_id: 'Traveler0000',
    full: true,
  });

  await execute(['look', '-c', 'Traveler0000', '--people'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/look', {
    character_id: 'Traveler0000',
    people: true,
  });

  await execute(
    ['look', '-c', 'Traveler0000', '--cursor', 'Nearby000000'],
    vi.fn(),
  );
  expect(invoke).toHaveBeenLastCalledWith('character/look', {
    character_id: 'Traveler0000',
    cursor: 'Nearby000000',
  });

  await execute(['route', '-c', 'Traveler0000', '--to', 'openpit'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/route', {
    character_id: 'Traveler0000',
    to: 'openpit',
  });

  invoke.mockResolvedValueOnce({
    ...initial,
    ok: false,
    error: { message: 'That destination is not adjacent.' },
  });

  await execute(['travel', '-c', 'Traveler0000', '--to', 'mossway'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/travel', {
    character_id: 'Traveler0000',
    to: 'mossway',
  });

  await execute(
    ['carriage', '-c', 'Traveler0000', '--to', 'dolgan', '--no-wait'],
    vi.fn(),
  );
  expect(invoke).toHaveBeenLastCalledWith('character/carriage', {
    character_id: 'Traveler0000',
    to: 'dolgan',
  });
});

it('rejects the removed paid-mode flags without sending requests', async () => {
  const invoke = stubInvoke(initial);

  for (const args of [
    ['rest', '-c', 'Traveler0000', '--inn'],
    ['travel', '-c', 'Traveler0000', '--to', 'dolgan', '--carriage'],
  ]) {
    await expect(execute(args, vi.fn())).rejects.toMatchObject({
      code: 'INVALID_ARGUMENTS',
    });
  }

  expect(invoke).not.toHaveBeenCalled();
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

  for (const flags of [
    [],
    [
      '--offer',
      '11111111-1111-4111-8111-111111111111',
      '--fixed-quest',
      'nina_selene_letter',
    ],
    ['--fixed-quest', 'nina_selene_letter', '--goal', '3'],
  ]) {
    await expect(
      execute(['quest-accept', '-c', 'Traveler0000', ...flags], vi.fn()),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENTS' });
  }

  expect(invoke).toHaveBeenCalledTimes(3);
});

it('maps goal-deliver flags to the delivery request', async () => {
  const invoke = stubInvoke(initial);

  await execute(
    [
      'goal-deliver',
      '-c',
      'Traveler0000',
      '--goal',
      '3',
      '--item',
      'ore',
      '--quantity',
      '12',
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('character/quests/goals/deliver', {
    character_id: 'Traveler0000',
    goal_id: 3,
    item_id: 'ore',
    quantity: 12,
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

it('maps item, recipe, active quest and journal discovery flags', async () => {
  const invoke = stubInvoke(initial);

  await execute(['items', '-c', 'Traveler0000', '--query', 'MP 回復'], vi.fn());
  await execute(
    ['recipes', '-c', 'Traveler0000', '--skill', 'cooking'],
    vi.fn(),
  );
  await execute(['quests', '-c', 'Traveler0000', '--active-only'], vi.fn());
  await execute(['journal', '-c', 'Traveler0000', '--query', 'wolf'], vi.fn());

  expect(invoke.mock.calls).toEqual([
    ['character/items', { character_id: 'Traveler0000', query: 'MP 回復' }],
    [
      'character/recipes',
      { character_id: 'Traveler0000', skill_id: 'cooking' },
    ],
    ['character/quests', { character_id: 'Traveler0000', active_only: true }],
    ['character/journal', { character_id: 'Traveler0000', query: 'wolf' }],
  ]);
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

it('adds changelog notices to hello only', async () => {
  const hello: AgentGameResponse = {
    ...initial,
    data: {
      ...initial.data,
      changelog: { published_at: '2026-09-18', title: 'Rest tuning' },
    },
  };

  stubInvoke(hello);
  expect(await execute(['hello', '-c', 'Traveler0000'], vi.fn())).toMatchObject(
    { hints: [{ note: expect.stringContaining('Rest tuning') }] },
  );

  expect(await execute(['characters'], vi.fn())).toEqual(hello);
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

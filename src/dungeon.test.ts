import { afterEach, expect, it, vi } from 'vitest';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';

const sleep = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('node:timers/promises', () => ({ setTimeout: sleep }));
afterEach(() => {
  vi.restoreAllMocks();
  sleep.mockClear();
});

const character = 'm7Qp2_aR9L-x';
const noel = 'Noel00000000';

function response(
  data: Record<string, unknown>,
  nextPoll?: number,
): AgentGameResponse {
  return {
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: '2026-11-30T00:00:00.000Z',
    ...(nextPoll === undefined ? {} : { next_poll_after_seconds: nextPoll }),
    data,
  };
}

/** A run response: 10 seconds to the next tick while fighting, 5 while preparing. */
function inRun(
  run: {
    number?: number;
    step: number;
    phase?: string;
    room?: string;
    can_advance?: true;
    battle?: { attempt: number };
    party_members_not_in_run?: number;
    seconds_until_anyone_can_advance?: number;
  },
  extra: Record<string, unknown> = {},
) {
  const phase = run.phase ?? 'preparing';

  return response(
    {
      dungeon: {
        run: {
          number: 12,
          room: 'gate',
          wipes: 0,
          wipe_limit: 3,
          ...run,
          phase,
        },
        members: [
          {
            character_id: character,
            display_name: 'Aria',
            leader: true,
            you: true,
          },
          { character_id: noel, display_name: 'Noel' },
        ],
        ...extra,
      },
    },
    phase === 'fighting' ? 10 : 5,
  );
}

/** The response to a move into `room` that started its battle. */
function fighting(step: number, room: string) {
  return inRun({ step, phase: 'fighting', room, battle: { attempt: 1 } });
}

function encounter(
  room: string,
  result: 'cleared' | 'wiped',
  knockedOut?: unknown[],
  attempt = 1,
) {
  return {
    last_encounter: {
      room,
      attempt,
      result,
      turns: 9,
      ...(knockedOut ? { knocked_out: knockedOut } : {}),
    },
  };
}

function rejected(details: Record<string, unknown>, retryAfter?: number) {
  return {
    ok: false,
    schema_version: agentSchemaVersion,
    server_time: '2026-11-30T00:00:00.000Z',
    data: {},
    error: {
      message: 'Rejected.',
      details,
      ...(retryAfter === undefined ? {} : { retry_after_seconds: retryAfter }),
    },
  } satisfies AgentGameResponse;
}

function stubResponses(...responses: AgentGameResponse[]) {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');
  for (const next of responses) invoke.mockResolvedValueOnce(next);

  return invoke;
}

const statusRead = ['character/dungeon', { character_id: character }];

function advanceCall(to: string, step: number) {
  return ['character/dungeon/advance', { character_id: character, to, step }];
}

it.each<[string[], string, Record<string, unknown>]>([
  [['status', '--include', 'map'], 'character/dungeon', { include: ['map'] }],
  [
    ['enter', '--dungeon', 'blue_abyss', '--layer', '3'],
    'character/dungeon/enter',
    { dungeon_id: 'blue_abyss', layer: 3 },
  ],
  [
    ['ready', '--auto', 'on', '--targets', 'keep_archer,keep_footman'],
    'character/dungeon/ready',
    { auto: true, targets: ['keep_archer', 'keep_footman'] },
  ],
  [
    ['ready', '--auto', 'off', '--targets', ''],
    'character/dungeon/ready',
    { auto: false, targets: [] },
  ],
  [
    ['advance', '--to', 'guardroom', '--step', '6', '--no-wait'],
    'character/dungeon/advance',
    { to: 'guardroom', step: 6 },
  ],
  [
    ['report', '--room', 'guardroom', '--attempt', '2', '--include', 'frames'],
    'character/dungeon/report',
    { room: 'guardroom', attempt: 2, include: ['frames'] },
  ],
])('dungeon %j sends one request', async (args, path, body) => {
  const invoke = stubResponses(inRun({ step: 6 }));

  await execute(['dungeon', ...args, '-c', character], vi.fn());

  expect(invoke.mock.calls).toEqual([
    [path, { character_id: character, ...body }],
  ]);
});

it('waits for the battle after advancing into it and returns its result', async () => {
  const won = inRun({ step: 8 }, encounter('guardroom', 'cleared'));
  const invoke = stubResponses(
    inRun({ step: 7, phase: 'fighting' }),
    inRun({ step: 7, phase: 'fighting' }),
    won,
  );

  const notify = vi.fn();

  expect(
    await execute(
      [
        'dungeon',
        'advance',
        '-c',
        character,
        '--to',
        'guardroom',
        '--step',
        '6',
      ],
      notify,
    ),
  ).toMatchObject({ ok: true, data: won.data });
  expect(invoke.mock.calls).toEqual([
    advanceCall('guardroom', 6),
    statusRead,
    statusRead,
  ]);
  expect(sleep.mock.calls).toEqual([[10_000], [10_000]]);
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({
      event: 'dungeon_wait',
      run_number: 12,
      step: 7,
    }),
  );
});

it('returns at once with --no-wait, and the ended run when the battle ends it', async () => {
  const invoke = stubResponses(inRun({ step: 7, phase: 'fighting' }));
  const args = ['dungeon', 'advance', '-c', character, '--to', 'keep_throne'];

  await execute([...args, '--step', '6', '--no-wait'], vi.fn());
  expect(invoke).toHaveBeenCalledTimes(1);

  const ended = response({
    dungeons: [],
    last_dungeon_run: { run_number: 12, result: 'cleared' },
  });

  invoke.mockReset();
  invoke
    .mockResolvedValueOnce(inRun({ step: 7, phase: 'fighting' }))
    .mockResolvedValueOnce(ended);

  expect(await execute([...args, '--step', '6'], vi.fn())).toMatchObject({
    ok: true,
    data: ended.data,
  });
  expect(invoke).toHaveBeenCalledTimes(2);
});

// Waiting until you can advance is dungeon status --wait, which also returns
// on a party message; advance itself sends once.
it('returns a cannot_advance_yet refusal at once', async () => {
  const notReady = rejected(
    { kind: 'cannot_advance_yet', seconds_until_anyone_can_advance: 200 },
    5,
  );

  const invoke = stubResponses(notReady);

  expect(
    await execute(
      ['dungeon', 'advance', '-c', character, '--to', 'well', '--step', '6'],
      vi.fn(),
    ),
  ).toMatchObject({
    ok: false,
    error: { details: { kind: 'cannot_advance_yet' } },
  });
  expect(invoke.mock.calls).toEqual([advanceCall('well', 6)]);
  expect(sleep).not.toHaveBeenCalled();
});

const routeArgs = [
  'dungeon',
  'advance',
  '-c',
  character,
  '--to',
  'armory,laboratory,mess_hall',
  '--step',
  '2',
];

it('moves through each room, sending the step of the previous response', async () => {
  const last = inRun({ step: 7 }, encounter('mess_hall', 'cleared'));
  const invoke = stubResponses(
    fighting(3, 'armory'),
    inRun({ step: 4 }, encounter('armory', 'cleared')),
    // A rest room has no battle; the earlier encounter stays in the response.
    inRun({ step: 5 }, encounter('armory', 'cleared')),
    fighting(6, 'mess_hall'),
    last,
  );

  expect(await execute(routeArgs, vi.fn())).toMatchObject({
    ok: true,
    data: last.data,
    repetition: {
      requested_rooms: ['armory', 'laboratory', 'mess_hall'],
      reached_rooms: ['armory', 'laboratory', 'mess_hall'],
      stopped_reason: 'route_completed',
    },
  });
  expect(invoke.mock.calls).toEqual([
    advanceCall('armory', 2),
    statusRead,
    advanceCall('laboratory', 4),
    advanceCall('mess_hall', 5),
    statusRead,
  ]);
});

it.each<[string, Record<string, unknown>, string[]]>([
  ['wiped', encounter('laboratory', 'wiped'), ['armory']],
  [
    'knocked_out',
    encounter('laboratory', 'cleared', [
      { display_name: 'Noel', turn: 4, by: 'keep_archer', action: 'volley' },
    ]),
    ['armory', 'laboratory'],
  ],
])(
  'stops the route when a battle ends %s',
  async (stoppedReason, result, reached) => {
    const invoke = stubResponses(
      fighting(3, 'armory'),
      inRun({ step: 4 }, encounter('armory', 'cleared')),
      fighting(5, 'laboratory'),
      inRun({ step: 6 }, result),
    );

    expect(await execute(routeArgs, vi.fn())).toMatchObject({
      ok: false,
      error: {
        message: 'The party stopped before reaching every room in --to.',
      },
      repetition: { reached_rooms: reached, stopped_reason: stoppedReason },
    });
    expect(invoke).toHaveBeenCalledTimes(4);
  },
);

it('stops the route when the read finds a later battle instead of the one it started', async () => {
  // Read late: the party wiped in armory, and another member tried it again and won.
  const retried = inRun(
    { step: 6 },
    encounter('armory', 'cleared', undefined, 2),
  );

  const invoke = stubResponses(fighting(3, 'armory'), retried);

  expect(await execute(routeArgs, vi.fn())).toMatchObject({
    ok: false,
    data: retried.data,
    repetition: { reached_rooms: [], stopped_reason: 'unknown' },
  });
  expect(invoke).toHaveBeenCalledTimes(2);
});

it('with ready --wait, returns once the party prepares again after its step', async () => {
  const back = inRun({ step: 6 }, encounter('guardroom', 'cleared'));
  const invoke = stubResponses(
    inRun({ step: 4 }),
    inRun({ step: 5, phase: 'fighting' }),
    back,
  );

  expect(
    await execute(['dungeon', 'ready', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: back.data });
  expect(invoke.mock.calls).toEqual([
    ['character/dungeon/ready', { character_id: character }],
    statusRead,
    statusRead,
  ]);
});

it('with ready --wait, returns when a party member brought you into a new run', async () => {
  const next = inRun({ number: 13, step: 0 });
  const invoke = stubResponses(inRun({ step: 8, phase: 'fighting' }), next);

  expect(
    await execute(['dungeon', 'ready', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: next.data });
  expect(invoke).toHaveBeenCalledTimes(2);
});

it('with ready --wait, returns once you can advance', async () => {
  const invoke = stubResponses(
    inRun({ step: 4 }),
    inRun({ step: 4, can_advance: true }),
  );

  expect(
    await execute(['dungeon', 'ready', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: { dungeon: { run: { can_advance: true } } } });
  expect(invoke).toHaveBeenCalledTimes(2);
});

it('with status --wait, reads until the step changes', async () => {
  const invoke = stubResponses(
    inRun({ step: 4 }),
    inRun({ step: 4 }),
    inRun({ step: 5, phase: 'fighting' }),
  );

  expect(
    await execute(['dungeon', 'status', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: { dungeon: { run: { step: 5 } } } });
  expect(invoke.mock.calls).toEqual([statusRead, statusRead, statusRead]);
});

// Once the leader can advance, nobody else can change the run, so the wait
// would last until the run ends unattended.
it('with status --wait, returns at once when you lead and can already advance', async () => {
  const invoke = stubResponses(inRun({ step: 0, can_advance: true }));

  expect(
    await execute(['dungeon', 'status', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: { dungeon: { run: { can_advance: true } } } });
  expect(invoke).toHaveBeenCalledTimes(1);
});

it('with status --wait, the leader waits for party members who have not joined, until anyone can advance', async () => {
  const joining = {
    step: 0,
    party_members_not_in_run: 1,
    seconds_until_anyone_can_advance: 200,
  };

  const waiting = { ...joining, can_advance: true as const };

  // The wait can begin before the leader can advance: gaining can_advance
  // while a member has yet to join does not end it.
  const invoke = stubResponses(
    inRun(joining),
    inRun(waiting),
    inRun({ step: 0, can_advance: true, party_members_not_in_run: 1 }),
  );

  expect(
    await execute(['dungeon', 'status', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: { dungeon: { run: { can_advance: true } } } });
  expect(invoke).toHaveBeenCalledTimes(3);
});

it('with status --wait, the leader does not wait for absent party members after the first move', async () => {
  const invoke = stubResponses(
    inRun({
      step: 2,
      can_advance: true,
      party_members_not_in_run: 1,
      seconds_until_anyone_can_advance: 200,
    }),
  );

  await execute(['dungeon', 'status', '-c', character, '--wait'], vi.fn());
  expect(invoke).toHaveBeenCalledTimes(1);
});

it.each([[['ready']], [['enter', '--dungeon', 'sleepless_keep']]])(
  'with %j --wait, the leader also waits for party members who have not joined',
  async (command) => {
    const waiting = {
      step: 0,
      can_advance: true as const,
      party_members_not_in_run: 1,
      seconds_until_anyone_can_advance: 200,
    };

    const invoke = stubResponses(
      inRun(waiting),
      inRun(waiting),
      inRun({ step: 0, can_advance: true }),
    );

    expect(
      await execute(
        ['dungeon', ...command, '-c', character, '--wait'],
        vi.fn(),
      ),
    ).toMatchObject({ data: { dungeon: { run: { can_advance: true } } } });
    expect(invoke).toHaveBeenCalledTimes(3);
  },
);

it('with status --wait, a member who can advance waits for the leader to move', async () => {
  const members = {
    members: [
      { character_id: character, display_name: 'Aria', you: true },
      { character_id: noel, display_name: 'Noel', leader: true },
    ],
  };

  const invoke = stubResponses(
    inRun({ step: 4, can_advance: true }, members),
    inRun({ step: 4, can_advance: true }, members),
    inRun({ step: 5, phase: 'fighting' }, members),
  );

  expect(
    await execute(['dungeon', 'status', '-c', character, '--wait'], vi.fn()),
  ).toMatchObject({ data: { dungeon: { run: { step: 5 } } } });
  expect(invoke).toHaveBeenCalledTimes(3);
});

it.each([
  [['status'], statusRead],
  [['ready'], ['character/dungeon/ready', { character_id: character }]],
  [
    ['enter', '--dungeon', 'sleepless_keep'],
    [
      'character/dungeon/enter',
      { character_id: character, dungeon_id: 'sleepless_keep' },
    ],
  ],
])(
  'with %j --wait, returns when a party message arrives',
  async (command, firstCall) => {
    const message = { number: 9, user_content: { text: 'Archers first?' } };
    const asked = {
      ...inRun({ step: 4 }),
      attention: {
        chat: { channel_id: 'party-12', new_messages: 1, messages: [message] },
      },
    };

    const invoke = stubResponses(inRun({ step: 4 }), asked);

    expect(
      await execute(
        ['dungeon', ...command, '-c', character, '--wait'],
        vi.fn(),
      ),
    ).toMatchObject({ attention: { chat: { messages: [message] } } });
    expect(invoke.mock.calls).toEqual([firstCall, statusRead]);
  },
);

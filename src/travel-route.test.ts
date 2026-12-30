import { afterEach, expect, it, vi } from 'vitest';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';
import { CliError } from './errors.js';

vi.mock('node:timers/promises', () => ({
  setTimeout: () => Promise.resolve(),
}));
afterEach(() => {
  vi.restoreAllMocks();
});

const character = 'Traveler0000';
const walkArgs = ['travel', '-c', character, '--to', 'darras,openpit,mossway'];

function response(data: AgentGameResponse['data']): AgentGameResponse {
  return {
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: '2026-10-27T00:00:00.000Z',
    ...(data.activity ? { next_poll_after_seconds: 5 } : {}),
    data,
  };
}

function walking(activityId: number, remaining: string[]) {
  return {
    kind: 'travel',
    activity_id: activityId,
    started_at: '2026-10-27T00:00:00.000Z',
    arrives_at: '2026-10-27T00:00:15.000Z',
    ...(remaining.length > 0 ? { remaining_locations: remaining } : {}),
  };
}

function arrival(activityId: number, result: Record<string, unknown> = {}) {
  return {
    kind: 'travel',
    activity_id: activityId,
    status: 'ENDED',
    end_reason: 'COMPLETED',
    ended_at: '2026-10-27T00:00:15.000Z',
    ...result,
  };
}

const departed = response({ activity: walking(1, ['openpit', 'mossway']) });

const onTheSecondSegment = response({
  activity: walking(2, ['mossway']),
  last_result: arrival(1, { quest_progress: { number: 4 } }),
});

function stubResponses(...responses: AgentGameResponse[]) {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');
  for (const answer of responses) invoke.mockResolvedValueOnce(answer);

  return invoke;
}

function reads(...activityIds: number[]) {
  return activityIds.map((activityId) => [
    'character/activity',
    { character_id: character, activity_id: activityId },
  ]);
}

it('sends the whole walk once and waits for each segment in turn', async () => {
  const invoke = stubResponses(
    departed,
    onTheSecondSegment,
    response({ activity: walking(3, []), last_result: arrival(2) }),
    response({ activity: null, last_result: arrival(3) }),
  );

  const notify = vi.fn();

  expect(await execute(walkArgs, notify)).toMatchObject({
    ok: true,
    data: { last_result: { activity_id: 3 } },
  });

  expect(invoke.mock.calls).toEqual([
    [
      'character/travel',
      { character_id: character, to: ['darras', 'openpit', 'mossway'] },
    ],
    ...reads(1, 2, 3),
  ]);

  // The last arrival reaches stdout, so only the earlier ones go to stderr.
  expect(
    notify.mock.calls.map(([value]) => (value as { event: string }).event),
  ).toEqual([
    'activity_accepted',
    'activity_result',
    'activity_accepted',
    'activity_result',
    'activity_accepted',
  ]);
  expect(notify).toHaveBeenCalledWith({
    event: 'activity_result',
    last_result: onTheSecondSegment.data.last_result,
  });
});

it.each([
  { flags: [], end: 3 },
  { flags: ['-a', '2'], end: 2 },
])(
  'resumes a walk with activity --wait $flags through segment $end',
  async ({ flags, end }) => {
    const invoke = stubResponses(
      onTheSecondSegment,
      response({ activity: walking(3, []), last_result: arrival(2) }),
      response({ activity: null, last_result: arrival(3) }),
    );

    const result = await execute(
      ['activity', '-c', character, '--wait', ...flags],
      vi.fn(),
    );

    expect(result).toMatchObject({
      ok: true,
      data: { last_result: { activity_id: end } },
    });
    expect(invoke.mock.calls.slice(1)).toEqual(
      end === 3 ? reads(2, 3) : reads(2),
    );
  },
);

it('reads every arrival by its number when the walk ended before the first read', async () => {
  const invoke = stubResponses(
    departed,
    response({ activity: null, last_result: arrival(1) }),
    response({ activity: null, last_result: arrival(2) }),
    response({ activity: null, last_result: arrival(3) }),
  );

  expect(await execute(walkArgs, vi.fn())).toMatchObject({
    ok: true,
    data: { last_result: { activity_id: 3 } },
  });
  expect(invoke.mock.calls.slice(1)).toEqual(reads(1, 2, 3));
});

it.each([
  [
    'an ambush',
    {
      ambush: { activity_id: 3 },
      route_stopped: { reason: 'ambush', remaining_locations: ['mossway'] },
    },
  ],
  ['a failed segment', { status: 'FAILED', end_reason: null }],
])(
  'reports a walk that %s ended before its last location',
  async (_case, result) => {
    const invoke = stubResponses(
      departed,
      onTheSecondSegment,
      response({ activity: null, last_result: arrival(2, result) }),
    );

    expect(await execute(walkArgs, vi.fn())).toMatchObject({
      ok: false,
      data: { last_result: { activity_id: 2, ...result } },
    });
    expect(invoke).toHaveBeenCalledTimes(3);
  },
);

it('points --no-wait at the segment being walked, whose number changes at each arrival', async () => {
  stubResponses(departed);

  expect(await execute([...walkArgs, '--no-wait'], vi.fn())).toMatchObject({
    hints: [{ note: expect.stringContaining(`\`activity -c ${character}\``) }],
  });
});

it.each([
  ['a segment before the last', [departed, onTheSecondSegment], ''],
  [
    'the last segment',
    [
      departed,
      onTheSecondSegment,
      response({ activity: walking(3, []), last_result: arrival(2) }),
    ],
    ' -a 3',
  ],
])(
  'points a lost read on %s at the activity that shows how the walk ended',
  async (_case, answers, option) => {
    stubResponses(...answers).mockRejectedValueOnce(
      new CliError('SERVICE_UNAVAILABLE'),
    );

    await expect(execute(walkArgs, vi.fn())).rejects.toMatchObject({
      detail: {
        outcome: 'unknown',
        hint: expect.stringContaining(`\`activity${option} -c ${character}\``),
      },
    });
  },
);

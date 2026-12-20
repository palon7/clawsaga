import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { GameClient } from './client.js';
import { CliError } from './errors.js';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';

const character = 'm7Qp2_aR9L-x';
const args = ['trade', '-c', character, '--id', '42', '--wait', '--after', '7'];
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function page(
  revision = 7,
  action = 'wait',
  remaining = 600000,
): AgentGameResponse {
  return {
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: new Date().toISOString(),
    next_poll_after_seconds: 5,
    data: {
      trade: {
        trade_id: 42,
        revision,
        action,
        expires_at: new Date(Date.now() + remaining).toISOString(),
      },
    },
  };
}

it('sends the reviewed version with the trade number', async () => {
  const invoke = vi
    .spyOn(GameClient.prototype, 'invoke')
    .mockResolvedValue(page());

  await execute(
    ['trade-approve', '-c', character, '--id', '42', '--offer-version', '3'],
    vi.fn(),
  );
  expect(invoke).toHaveBeenCalledWith('character/trade/approve', {
    character_id: character,
    trade_id: 42,
    version: 3,
  });
});

it.each([page(8), page(7, 'approve'), page(7, 'done')])(
  'returns a preexisting change, required action or terminal state immediately',
  async (response) => {
    const invoke = vi
      .spyOn(GameClient.prototype, 'invoke')
      .mockResolvedValue(response);

    expect(await execute(args, vi.fn())).toMatchObject({ data: response.data });
    expect(invoke).toHaveBeenCalledTimes(1);
  },
);

it('returns a change on the next read and never sends an approval', async () => {
  vi.useFakeTimers();
  const invoke = vi
    .spyOn(GameClient.prototype, 'invoke')
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page(8, 'done'));

  const result = execute(args, vi.fn());
  await vi.advanceTimersByTimeAsync(5000);
  expect(await result).toMatchObject({ data: { trade: { revision: 8 } } });
  expect(invoke.mock.calls.map(([path, input]) => [path, input])).toEqual(
    Array(2).fill([
      'character/trade',
      { character_id: character, trade_id: 42 },
    ]),
  );
});

it.each([
  [600000, 300000, 'wait_timed_out'],
  [6700, 6700, 'trade_deadline_reached'],
] as const)(
  'includes a stalled request in the deadline for %i ms remaining',
  async (remaining, limit, wait_result) => {
    vi.useFakeTimers();
    const first = page(7, 'wait', remaining);
    const invoke = vi
      .spyOn(GameClient.prototype, 'invoke')
      .mockResolvedValueOnce(first)
      .mockImplementation(() => new Promise(() => {}));

    const result = execute(args, vi.fn());
    await vi.advanceTimersByTimeAsync(limit);
    expect(await result).toMatchObject({ wait_result, data: first.data });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke.mock.calls[1]?.[2]?.aborted).toBe(true);
  },
);

it('returns a transport failure before the deadline as an error', async () => {
  vi.spyOn(GameClient.prototype, 'invoke').mockRejectedValue(
    new CliError('SERVICE_UNAVAILABLE'),
  );
  await expect(execute(args, vi.fn())).rejects.toMatchObject({
    code: 'SERVICE_UNAVAILABLE',
  });
});

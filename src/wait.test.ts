import { afterEach, expect, it, vi } from 'vitest';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';

const sleep = vi.hoisted(() =>
  vi.fn<(milliseconds: number) => Promise<void>>(),
);

vi.mock('node:timers/promises', () => ({ setTimeout: sleep }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  sleep.mockReset();
});

const now = Date.parse('2026-12-29T00:00:00.000Z');
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();

const envelope = {
  schema_version: agentSchemaVersion,
  server_time: at(0),
};

const refusal: AgentGameResponse = {
  ...envelope,
  ok: false,
  error: { code: 'TRAVELLING', message: 'You are travelling.' },
  data: {},
};

const arrived: AgentGameResponse = { ...envelope, ok: true, data: {} };

function walking(
  arrivesInMinutes: number,
  route: { remaining_locations?: string[]; route_arrives_at?: string } = {},
): AgentGameResponse {
  return {
    ...envelope,
    ok: true,
    data: {
      activity: {
        kind: 'travel',
        activity_id: 1,
        status: 'RUNNING',
        started_at: at(-1),
        arrives_at: at(arrivesInMinutes),
        ...route,
      },
    },
  };
}

function waitTenMinutes(...responses: AgentGameResponse[]) {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  sleep.mockImplementation((milliseconds) => {
    vi.setSystemTime(Date.now() + milliseconds);

    return Promise.resolve();
  });

  const invoke = vi.spyOn(GameClient.prototype, 'invoke');
  for (const response of responses) invoke.mockResolvedValueOnce(response);

  return execute(['wait', '-c', 'm7Qp2_aR9L-x', '--until', at(10)], vi.fn());
}

it.each([
  ['arrives after the time', walking(11)],
  [
    'reaches its last location after the time',
    walking(1, {
      remaining_locations: ['corvent'],
      route_arrives_at: at(11),
    }),
  ],
])('refuses at once when the walk %s', async (_, activity) => {
  const output = await waitTenMinutes(refusal, activity);

  expect(output).toMatchObject({ ok: false });
  expect(sleep).not.toHaveBeenCalled();
});

it.each([
  ['arrives before the time', walking(3)],
  [
    'reaches its last location before the time',
    walking(1, { remaining_locations: ['corvent'], route_arrives_at: at(3) }),
  ],
])('waits when the walk %s', async (_, activity) => {
  const output = await waitTenMinutes(refusal, activity, arrived);

  expect(output).toMatchObject({ ok: true });
  expect(sleep).toHaveBeenCalledWith(600_000);
});

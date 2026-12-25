import { afterEach, expect, it, vi } from 'vitest';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';
import { CliError } from './errors.js';

const sleep = vi.hoisted(() =>
  vi.fn<(milliseconds: number) => Promise<void>>(() => Promise.resolve()),
);

vi.mock('node:timers/promises', () => ({ setTimeout: sleep }));
afterEach(() => {
  vi.restoreAllMocks();
  sleep.mockReset();
});

const character = 'm7Qp2_aR9L-x';
const read = ['character/chat', { character_id: character, new_only: true }];

function page(
  messages: Record<string, unknown>[],
  extra: Partial<AgentGameResponse> = {},
): AgentGameResponse {
  return {
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: '2026-12-03T00:00:00.000Z',
    ...(messages.length === 0 ? { next_poll_after_seconds: 5 } : {}),
    data: {
      chat: { channel: { id: 'dolgan' }, messages, next_cursor: null },
    },
    ...extra,
  };
}

function stubPages(...pages: AgentGameResponse[]) {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');
  for (const response of pages) invoke.mockResolvedValueOnce(response);

  return invoke;
}

it('reads only new messages at the interval each empty page gives until one arrives', async () => {
  const arrived = page([{ number: 31, text_ref: 'm31' }]);
  const invoke = stubPages(page([]), page([]), arrived);
  const notify = vi.fn();

  const output = await execute(['chat', '-c', character, '--wait'], notify);

  expect(output).toMatchObject({ ok: true, data: arrived.data });
  expect(invoke.mock.calls).toEqual([read, read, read]);
  expect(sleep.mock.calls).toEqual([[5_000], [5_000]]);
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ event: 'chat_wait' }),
  );
});

it('counts request time toward the deadline and returns the last empty page', async () => {
  let elapsed = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
  sleep.mockImplementation((milliseconds) => {
    elapsed += milliseconds;

    return Promise.resolve();
  });
  const invoke = vi
    .spyOn(GameClient.prototype, 'invoke')
    .mockImplementation(() => {
      elapsed += 1_000;

      return Promise.resolve(
        page([], { server_time: new Date(elapsed).toISOString() }),
      );
    });

  const output = await execute(['chat', '-c', character, '--wait'], vi.fn());

  expect(elapsed).toBe(295_000);
  expect(output).toMatchObject({
    server_time: new Date(elapsed).toISOString(),
    data: { chat: { messages: [] } },
  });
  expect(invoke).toHaveBeenCalledTimes(50);
});

it('ends a wait on the location channel when party messages are delivered', async () => {
  const delivered = page([], {
    attention: {
      chat: {
        channel_id: 'party:4',
        new_messages: 1,
        messages: [{ number: 52 }],
      },
    },
  });

  const invoke = stubPages(page([]), delivered);

  await execute(
    ['chat', '-c', character, '--wait', '--channel', 'location'],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledTimes(2);
});

it('ends a wait when a party member brings you into a dungeon run, not while the run waits for you elsewhere', async () => {
  const waiting = page([], {
    attention: { party_run: { status: 'waiting_for_you' } },
  });

  const brought = page([], {
    attention: { party_run: { status: 'brought_you_in' } },
  });

  const invoke = stubPages(waiting, waiting, brought);

  await execute(['chat', '-c', character, '--wait'], vi.fn());

  expect(invoke).toHaveBeenCalledTimes(3);
});

it('refuses --wait with a cursor and sends nothing', async () => {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');

  await expect(
    execute(['chat', '-c', character, '--wait', '--before', '40'], vi.fn()),
  ).rejects.toMatchObject(
    new CliError('INVALID_ARGUMENTS', { fields: ['wait'] }),
  );
  expect(invoke).not.toHaveBeenCalled();
});

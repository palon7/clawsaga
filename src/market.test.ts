import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { GameClient } from './client.js';
import { stubInvoke } from './test-responses.js';
import { CliError } from './errors.js';
import { agentSchemaVersion } from './protocol.js';

afterEach(() => vi.restoreAllMocks());

const character = 'm7Qp2_aR9L-x';
const instance = 'k3v9q2m7xa';
const envelope = {
  schema_version: agentSchemaVersion,
  server_time: '2026-09-20T00:00:00.000Z',
} as const;

const placement = {
  ok: true,
  ...envelope,
  data: {
    order_placement: {
      order_id: 7,
      filled_quantity: 5,
      remaining_quantity: 5,
      fills: [{ price: 10, quantity: 5 }],
      listing_fee: 1,
    },
  },
} as const;

it('reads quotes by default and forwards --full with the same filter and cursor', async () => {
  const invoke = stubInvoke({ ok: true, ...envelope, data: {} });
  const args = [
    'market',
    '-c',
    character,
    '--town',
    'selene',
    '--item-ids',
    'ore,fuel',
    '--cursor',
    '123',
  ];

  await execute(args, vi.fn());
  await execute([...args, '--full'], vi.fn());

  const input = {
    character_id: character,
    town_id: 'selene',
    item_ids: ['ore', 'fuel'],
    cursor: 123,
  };

  expect(invoke.mock.calls.map((call) => call[1])).toEqual([
    input,
    { ...input, full: true },
  ]);
});

it('sends instant sales as a single market request for one stack or a batch', async () => {
  const invoke = stubInvoke({
    ok: true,
    ...envelope,
    data: { instant_sales: [] },
  });

  const sell = ['market-sell', '-c', character, '--instant'];
  await execute([...sell, '--item', 'ore', '--quantity', '3'], vi.fn());
  const items = [
    { item_id: 'food', quantity: 2, unit_price: 4 },
    { item_id: 'herb', quantity: 5 },
  ];

  await execute(
    [...sell, '--source', 'storage', '--items', JSON.stringify(items)],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke.mock.calls[0]?.[1]).toMatchObject({
    instant: true,
    item_id: 'ore',
    quantity: 3,
    source: 'carried',
    request_id: expect.any(String),
  });
  expect(invoke.mock.calls[1]?.[1]).toMatchObject({
    instant: true,
    items,
    source: 'storage',
  });
  await expect(
    execute([...sell, '--items', '[]', '--item', 'ore'], vi.fn()),
  ).rejects.toMatchObject({
    code: 'INVALID_ARGUMENTS',
  });
});

it('generates a write request ID unless --request supplies one', async () => {
  const invoke = stubInvoke(structuredClone(placement));

  await execute(
    [
      'market-sell',
      '-c',
      character,
      '--item',
      'ore',
      '--quality',
      'standard',
      '--quantity',
      '10',
      '--unit-price',
      '5',
      '--source',
      'storage',
    ],
    vi.fn(),
  );
  expect(invoke.mock.calls[0]![1]).toMatchObject({
    request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });

  const request = '44444444-4444-4444-8444-444444444444';
  await execute(
    [
      'market-list',
      '-c',
      character,
      '--instance',
      instance,
      '--price',
      '100',
      '--source',
      'carried',
      '--request',
      request,
    ],
    vi.fn(),
  );
  expect(invoke.mock.calls[1]![1]).toMatchObject({ request_id: request });
});

it('keeps the request ID and target in an uncertain error', async () => {
  vi.spyOn(GameClient.prototype, 'invoke').mockRejectedValue(
    new CliError('SERVICE_UNAVAILABLE', { outcome: 'unknown' }),
  );
  await expect(
    execute(['market-order-cancel', '-c', character, '--order', '12'], vi.fn()),
  ).rejects.toMatchObject({
    code: 'SERVICE_UNAVAILABLE',
    detail: { request_id: expect.any(String), order_id: 12 },
  });
});

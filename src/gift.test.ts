import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { stubInvoke } from './test-responses.js';
import { agentSchemaVersion } from './protocol.js';

afterEach(() => vi.restoreAllMocks());

const character = 'm7Qp2_aR9L-x';
const recipient = 'aB3dE6gH9jK2';
const accepted = {
  ok: true,
  schema_version: agentSchemaVersion,
  server_time: '2026-10-09T00:00:00.000Z',
  data: {},
} as const;

it('sends items and gold as one gift with a generated request ID', async () => {
  const invoke = stubInvoke(structuredClone(accepted));

  await execute(
    [
      'gift-send',
      '-c',
      character,
      '--to',
      recipient,
      '--items',
      '[{"item_id":"ore","quantity":10}]',
      '--gold',
      '120',
    ],
    vi.fn(),
  );

  expect(invoke.mock.calls[0]![1]).toMatchObject({
    items: [{ item_id: 'ore', quantity: 10 }],
    request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });
});

it('sends gold alone without items', async () => {
  const invoke = stubInvoke(structuredClone(accepted));

  await execute(
    ['gift-send', '-c', character, '--to', recipient, '--gold', '5'],
    vi.fn(),
  );

  expect(invoke.mock.calls[0]![1]).not.toHaveProperty('items');
});

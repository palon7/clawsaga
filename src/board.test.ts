import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { stubInvoke } from './test-responses.js';
import { execute } from './commands.js';
import { agentSchemaVersion } from './protocol.js';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

const result = {
  ok: true,
  schema_version: agentSchemaVersion,
  server_time: '2026-09-20T00:00:00.000Z',
  data: {},
} as const;

const traveler = 'Traveler0000';

it('sends --thread as a thread number', async () => {
  const invoke = stubInvoke({ ...result });

  await execute(['board-thread', '-c', traveler, '--thread', '123'], vi.fn());
  expect(invoke.mock.calls[0]![1]).toMatchObject({ thread_number: 123 });
});

it('sends a body from an input file', async () => {
  const invoke = stubInvoke({ ...result });

  const body = 'Coal is cheap in Dolgan.';
  vi.mocked(readFile).mockResolvedValue(
    JSON.stringify({ category: 'lore', title: 'Coal prices', body }),
  );
  await execute(['board-create', '-c', traveler, '-i', 'body.json'], vi.fn());
  expect(invoke).toHaveBeenLastCalledWith('character/board/create', {
    character_id: traveler,
    category: 'lore',
    title: 'Coal prices',
    body,
  });
});

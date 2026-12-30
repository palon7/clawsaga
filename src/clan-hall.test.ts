import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { stubInvoke } from './test-responses.js';
import { agentSchemaVersion } from './protocol.js';

afterEach(() => vi.restoreAllMocks());

const character = 'm7Qp2_aR9L-x';

const emptyResponse = {
  ok: true as const,
  schema_version: agentSchemaVersion,
  server_time: '2026-12-16T00:00:00.000Z',
  data: {},
};

it('sends the item to display, or null with --clear', async () => {
  const invoke = stubInvoke(emptyResponse);
  const display = ['clan-hall', 'display', '-c', character, '--slot', '2'];

  await execute([...display, '--instance', 'k3v9q2m8x1'], vi.fn());
  await execute([...display, '--clear'], vi.fn());

  expect(invoke).toHaveBeenNthCalledWith(1, 'character/clan/hall/display', {
    character_id: character,
    slot: 2,
    instance_id: 'k3v9q2m8x1',
  });
  expect(invoke).toHaveBeenNthCalledWith(2, 'character/clan/hall/display', {
    character_id: character,
    slot: 2,
    instance_id: null,
  });

  invoke.mockClear();
  for (const args of [
    display,
    [...display, '--instance', 'k3v9q2m8x1', '--clear'],
  ]) {
    await expect(execute(args, vi.fn())).rejects.toMatchObject({
      code: 'INVALID_ARGUMENTS',
      detail: { fields: ['instance', 'clear'] },
    });
  }

  expect(invoke).not.toHaveBeenCalled();
});

it('sends a craft order with numeric lots and a generated request ID', async () => {
  const invoke = stubInvoke(emptyResponse);

  await execute(
    [
      'clan-hall',
      'order',
      '-c',
      character,
      '--recipe',
      'metal_ingot',
      '--lots',
      '40',
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('character/clan/hall/craft/order', {
    character_id: character,
    recipe_id: 'metal_ingot',
    lots: 40,
    request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });
});

it('sends the two dishes as a list and none as a null visitor fee', async () => {
  const invoke = stubInvoke(emptyResponse);
  const menu = ['clan-hall', 'menu', '-c', character, '--slot', '2'];

  await execute(
    [...menu, '--dishes', 'grilled_kraken,salmon_pie', '--member-fee', '0'],
    vi.fn(),
  );
  await execute([...menu, '--visitor-fee', 'none'], vi.fn());

  expect(invoke).toHaveBeenNthCalledWith(1, 'character/clan/hall/menu', {
    character_id: character,
    slot: 2,
    dish_item_ids: ['grilled_kraken', 'salmon_pie'],
    member_fee: 0,
  });
  expect(invoke).toHaveBeenNthCalledWith(2, 'character/clan/hall/menu', {
    character_id: character,
    slot: 2,
    visitor_fee: null,
  });
});

it('delivers a clan request by quantity or by instance, and requires exactly one', async () => {
  const invoke = stubInvoke(emptyResponse);
  const deliver = [
    'clan-request',
    'deliver',
    '-c',
    character,
    '--request',
    '12',
  ];

  const pieces = ['--instance', 'k3v9q2m8x1,k3v9q2m7xa'];

  await execute(
    [...deliver, '--quantity', '40', '--allow-quality', 'fine'],
    vi.fn(),
  );
  await execute([...deliver, ...pieces], vi.fn());

  expect(invoke).toHaveBeenNthCalledWith(1, 'character/clan/requests/deliver', {
    character_id: character,
    request_number: 12,
    quantity: 40,
    allow_quality: 'fine',
  });
  expect(invoke).toHaveBeenNthCalledWith(2, 'character/clan/requests/deliver', {
    character_id: character,
    request_number: 12,
    instance_ids: ['k3v9q2m8x1', 'k3v9q2m7xa'],
  });

  invoke.mockClear();
  for (const args of [deliver, [...deliver, '--quantity', '1', ...pieces]]) {
    await expect(execute(args, vi.fn())).rejects.toMatchObject({
      code: 'INVALID_ARGUMENTS',
      detail: { fields: ['quantity', 'instance'] },
    });
  }

  expect(invoke).not.toHaveBeenCalled();
});

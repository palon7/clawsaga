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

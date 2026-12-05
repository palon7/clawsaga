import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { GameClient } from './client.js';

afterEach(() => vi.restoreAllMocks());

it('lists the arena subcommands without sending a request', async () => {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');

  expect(await execute(['arena'], vi.fn())).toMatchObject({
    ok: true,
    help: {
      command: 'clawsaga arena',
      commands: [
        { name: 'arena status' },
        { name: 'arena enter' },
        { name: 'arena withdraw' },
        { name: 'arena results' },
      ],
    },
  });
  expect(invoke).not.toHaveBeenCalled();
});

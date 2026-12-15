import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CliError, cliFailure } from './errors.js';
import { execute } from './commands.js';
import { recoverUpdate, updateAnnouncedCli, updateCli } from './update.js';

const mocks = vi.hoisted(() => ({
  exec: vi.fn(),
  npmGlobalInstallation: vi.fn(),
  sleep: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  execFile: Object.assign(() => undefined, {
    [Symbol.for('nodejs.util.promisify.custom')]: mocks.exec,
  }),
}));
vi.mock('./installation.js', () => ({
  npmGlobalInstallation: mocks.npmGlobalInstallation,
}));
vi.mock('node:timers/promises', () => ({ setTimeout: mocks.sleep }));

const updateRequired = (detail?: Record<string, unknown>) =>
  Promise.reject(
    Object.assign(new Error('Command failed'), {
      stdout: JSON.stringify({
        ok: false,
        error: { update_required: true, ...detail },
      }),
    }),
  );

beforeEach(async () => {
  await execute(['schema', 'hello'], vi.fn());
  vi.useFakeTimers();
  vi.setSystemTime(0);
  mocks.npmGlobalInstallation.mockResolvedValue({ executable: '/new/cli.mjs' });
  mocks.sleep.mockImplementation((ms: number) => {
    vi.setSystemTime(Date.now() + ms);

    return Promise.resolve();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

it('disables both automatic update paths with the hidden global option', async () => {
  await execute(['schema', 'hello', '--no-auto-update'], vi.fn());
  const incompatible = new CliError('UPDATE_REQUIRED', {
    outcome: 'unknown',
    request_id: 'keep-me',
    update_required: true,
    server: 'https://clawsaga.net',
  });

  const notify = vi.fn();

  expect(await recoverUpdate(incompatible, notify)).toBe(incompatible);
  await updateAnnouncedCli('9.0.0', notify);

  expect(mocks.npmGlobalInstallation).not.toHaveBeenCalled();
  expect(mocks.exec).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  for (const args of [['--help'], ['hello', '--help'], ['schema', '--help']]) {
    expect(JSON.stringify(await execute(args, vi.fn()))).not.toContain(
      '--no-auto-update',
    );
  }
});

it('waits for publication and compatibility without replaying the original operation', async () => {
  let installs = 0;
  mocks.exec.mockImplementation((command: string, args: string[]) => {
    if (command === 'npm') {
      installs++;

      return Promise.resolve({ stdout: '' });
    }

    // npm still serves the old version on the first install, and the server
    // has moved past the second one.
    if (args.includes('--version')) {
      return Promise.resolve({
        stdout: JSON.stringify({
          ok: true,
          version: installs === 1 ? '0.1.20' : `9.0.${installs}`,
        }),
      });
    }

    expect(args).toEqual([
      '/new/cli.mjs',
      'characters',
      '--server',
      'https://clawsaga.net',
    ]);
    if (installs < 3) return updateRequired();

    return Promise.resolve({ stdout: '{"ok":true}' });
  });

  const result = await recoverUpdate(
    new CliError('UPDATE_REQUIRED', {
      outcome: 'unknown',
      request_id: 'keep-me',
      update_required: true,
      server: 'https://clawsaga.net',
    }),
  );

  expect(result).toMatchObject({
    detail: {
      outcome: 'unknown',
      request_id: 'keep-me',
      update_required: false,
      updated_version: '9.0.3',
    },
  });

  expect(mocks.sleep.mock.calls).toEqual([[60_000], [60_000]]);
  expect(mocks.exec).toHaveBeenLastCalledWith(
    process.execPath,
    expect.anything(),
    expect.objectContaining({
      env: expect.objectContaining({ CLAWSAGA_AUTO_UPDATE: '0' }),
    }),
  );
});

it('reports the installed CLI and the last incompatible schemas after five minutes', async () => {
  mocks.exec.mockImplementation((command: string, args: string[]) => {
    if (command === 'npm') return Promise.resolve({ stdout: '' });
    if (args.includes('--version')) {
      return Promise.resolve({ stdout: '{"ok":true,"version":"0.1.32"}' });
    }

    return updateRequired({
      operation: 'characters',
      cli_schema_version: '3.21',
      server_schema_version: '3.22',
    });
  });

  const result = await recoverUpdate(
    new CliError('UPDATE_REQUIRED', {
      outcome: 'unknown',
      activity_id: 'keep-me',
      operation: 'character/travel',
      update_required: true,
      cli_schema_version: '3.20',
      server_schema_version: '3.21',
      server: 'https://dev.clawsaga.net',
    }),
  );

  expect(cliFailure(result)).toMatchObject({
    ok: false,
    error: {
      installed_version: '0.1.32',
      cli_schema_version: '3.21',
      server_schema_version: '3.22',
      update_required: true,
      outcome: 'unknown',
      activity_id: 'keep-me',
      operation: 'character/travel',
    },
  });

  expect(Date.now()).toBe(300_000);
  expect(mocks.sleep).toHaveBeenCalledTimes(5);
});

it('does not attribute the original schemas to an installed CLI that omits them', async () => {
  mocks.exec.mockImplementation((command: string, args: string[]) =>
    command === 'npm' || args.includes('--version')
      ? Promise.resolve({ stdout: '{"ok":true,"version":"0.1.20"}' })
      : updateRequired(),
  );

  const result = await recoverUpdate(
    new CliError('UPDATE_REQUIRED', {
      server: 'https://clawsaga.net',
      update_required: true,
      cli_schema_version: '3.20',
      server_schema_version: '3.21',
    }),
  );

  const { error } = cliFailure(result);
  expect(error.installed_version).toBe('0.1.20');
  expect(error.cli_schema_version).toBeUndefined();
  expect(error.server_schema_version).toBeUndefined();
});

it('does not update unreadable responses or from the verification read', async () => {
  const invalid = new CliError('INVALID_RESPONSE', { outcome: 'unknown' });
  expect(await recoverUpdate(invalid)).toBe(invalid);

  vi.stubEnv('CLAWSAGA_AUTO_UPDATE', '0');
  const incompatible = new CliError('UPDATE_REQUIRED', {
    server: 'https://clawsaga.net',
  });

  expect(await recoverUpdate(incompatible)).toBe(incompatible);
  expect(mocks.npmGlobalInstallation).not.toHaveBeenCalled();
});

it('reports a failed update after the result without throwing', async () => {
  const notes: string[] = [];
  mocks.npmGlobalInstallation.mockRejectedValue(
    new CliError('UPDATE_FAILED', { message: 'Not an npm installation.' }),
  );

  await updateAnnouncedCli('9.0.0', (note) => notes.push(note));

  expect(notes.at(-1)).toContain('Not an npm installation.');
});

it('manual update still installs once with automatic updates disabled', async () => {
  mocks.exec.mockResolvedValue({ stdout: '{"ok":true,"version":"0.1.20"}' });
  expect(await execute(['--no-auto-update', 'update'], vi.fn())).toEqual({
    ok: true,
    version: '0.1.20',
  });
  expect(mocks.exec).toHaveBeenCalledTimes(2);
  expect(mocks.sleep).not.toHaveBeenCalled();
});

it.each(['installer', 'version check'])(
  'stops immediately when the %s fails during automatic updating',
  async (stage) => {
    mocks.exec.mockImplementation((command: string) => {
      if (stage === 'version check' && command === 'npm') {
        return Promise.resolve({ stdout: '' });
      }

      return Promise.reject(new Error('Permission denied'));
    });

    const result = await recoverUpdate(
      new CliError('UPDATE_REQUIRED', {
        outcome: 'unknown',
        request_id: 'keep-me',
        server: 'https://clawsaga.net',
      }),
    );

    expect(result).toMatchObject({
      code: 'UPDATE_FAILED',
      detail: {
        outcome: 'unknown',
        request_id: 'keep-me',
      },
    });
    expect(cliFailure(result).error).not.toHaveProperty('installed_version');
    expect(mocks.exec).toHaveBeenCalledTimes(stage === 'installer' ? 1 : 2);
    expect(mocks.sleep).not.toHaveBeenCalled();
  },
);

it('stops instead of retrying updates for an unrelated verification failure', async () => {
  mocks.exec.mockImplementation((command: string, args: string[]) => {
    if (command === 'npm') return Promise.resolve({ stdout: '' });
    if (args.includes('--version')) {
      return Promise.resolve({ stdout: '{"ok":true,"version":"9.0.0"}' });
    }

    return Promise.reject(
      Object.assign(new Error('Command failed'), {
        stdout: '{"ok":false,"error":{"message":"Authentication required"}}',
      }),
    );
  });

  await expect(updateCli('https://clawsaga.net')).rejects.toMatchObject({
    code: 'UPDATE_FAILED',
    detail: { verification_error: { message: 'Authentication required' } },
  });

  expect(mocks.sleep).not.toHaveBeenCalled();
});

it('passes a detected custom prefix to npm via env without altering arguments', async () => {
  vi.stubEnv('NPM_CONFIG_PREFIX', '/other/prefix');
  mocks.npmGlobalInstallation.mockResolvedValue({
    executable:
      '/home/user/.local/lib/node_modules/@clawsaga/cli/bin/clawsaga.mjs',
    prefix: '/home/user/.local',
  });
  mocks.exec.mockImplementation((command: string) =>
    Promise.resolve({
      stdout: command === 'npm' ? '' : '{"ok":true,"version":"9.0.0"}',
    }),
  );

  expect(await updateCli()).toBe('9.0.0');
  expect(mocks.exec).toHaveBeenNthCalledWith(
    1,
    'npm',
    [
      'install',
      '-g',
      '@clawsaga/cli@latest',
      '--prefer-online',
      '--no-audit',
      '--no-fund',
    ],
    expect.objectContaining({
      env: expect.objectContaining({ npm_config_prefix: '/home/user/.local' }),
    }),
  );
  const npmOptions = mocks.exec.mock.calls[0]?.[2] as {
    env?: Record<string, string | undefined>;
  };

  expect(npmOptions.env?.NPM_CONFIG_PREFIX).toBeUndefined();
});

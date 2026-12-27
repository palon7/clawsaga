import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { z } from 'zod';
import { CliError, cliFailure } from './errors.js';
import {
  npmGlobalInstallation,
  type NpmGlobalInstallation,
} from './installation.js';

const exec = promisify(execFile);
const resultSchema = z.object({
  ok: z.boolean(),
  version: z.string().optional(),
  error: z
    .object({
      update_required: z.boolean().optional(),
      cli_schema_version: z.string().optional(),
      server_schema_version: z.string().optional(),
    })
    .passthrough()
    .optional(),
});

function npmEnv(prefix?: string): NodeJS.ProcessEnv | undefined {
  if (!prefix) return undefined;

  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.toLowerCase() !== 'npm_config_prefix') env[key] = value;
  }

  env.npm_config_prefix = prefix;

  return env;
}

async function runNpm(args: string[], timeout: number, prefix?: string) {
  const env = npmEnv(prefix);

  return exec('npm', args, {
    timeout,
    // A project's npm configuration must not redirect the global installation.
    cwd: homedir(),
    ...(env ? { env } : {}),
    // npm is a .cmd file on Windows. The arguments are fixed, never server or player input.
    shell: process.platform === 'win32',
  });
}

async function readCli(executable: string, args: string[], timeout: number) {
  const output = await exec(process.execPath, [executable, ...args], {
    timeout,
    env: { ...process.env, CLAWSAGA_AUTO_UPDATE: '0' },
  }).catch((error: unknown) => {
    // A failed game command still emits a structured result on stdout.
    if (
      error &&
      typeof error === 'object' &&
      'stdout' in error &&
      typeof error.stdout === 'string' &&
      error.stdout.trim()
    ) {
      return { stdout: error.stdout };
    }

    throw error;
  });

  return resultSchema.parse(JSON.parse(output.stdout));
}

async function installLatest(
  installation: NpmGlobalInstallation,
  remaining: () => number,
) {
  await runNpm(
    [
      'install',
      '-g',
      '@clawsaga/cli@latest',
      '--prefer-online',
      '--no-audit',
      '--no-fund',
    ],
    remaining(),
    installation.prefix,
  );

  const installed = await readCli(
    installation.executable,
    ['--version'],
    remaining(),
  );

  if (!installed.ok || !installed.version) throw new CliError('UPDATE_FAILED');

  return installed.version;
}

/**
 * Installs the latest CLI with npm and returns its version. A manual update
 * installs once. With `server`, it repeats every 60 seconds for up to five
 * minutes until a read on that server no longer requires an update, because
 * npm can publish the compatible version after the server is deployed. A read
 * that fails for any other reason stops the retries with UPDATE_FAILED.
 */
export async function updateCli(server?: string): Promise<string> {
  const deadline = Date.now() + 300_000;
  const remaining = () => Math.max(1, deadline - Date.now());
  try {
    const installation = await npmGlobalInstallation((args, prefix) =>
      runNpm(args, remaining(), prefix),
    );

    for (;;) {
      const installedVersion = await installLatest(installation, remaining);
      if (!server) return installedVersion;

      const check = await readCli(
        installation.executable,
        ['characters', '--server', server],
        remaining(),
      );

      if (check.ok) return installedVersion;
      if (!check.error?.update_required) {
        throw new CliError('UPDATE_FAILED', {
          message:
            'The CLI was updated, but play could not be verified. Stop and resolve the verification error before continuing.',
          verification_error: check.error,
        });
      }

      await sleep(Math.min(60_000, remaining()));
      if (Date.now() >= deadline) {
        throw new CliError('UPDATE_FAILED', {
          message:
            'npm installed the latest CLI, but it still does not support this server’s schema. If a development server is ahead of npm, retrying will not help until a compatible CLI is published. Check any uncertain action’s outcome before another change.',
          installed_version: installedVersion,
          cli_schema_version: check.error.cli_schema_version,
          server_schema_version: check.error.server_schema_version,
          update_required: true,
        });
      }
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError('UPDATE_FAILED');
  }
}

let autoUpdateEnabled = true;

export function configureAutoUpdate(enabled: boolean) {
  autoUpdateEnabled = enabled;
}

function automaticUpdatesDisabled() {
  return !autoUpdateEnabled || process.env.CLAWSAGA_AUTO_UPDATE === '0';
}

/**
 * Installs the newer CLI a server announced, after the command's result has
 * been printed. A failed update is reported and does not change the result.
 */
export async function updateAnnouncedCli(
  version: string,
  notify: (message: string) => void,
) {
  if (automaticUpdatesDisabled()) return;

  notify(
    `Updating the CLI to ${version}. The result above is final; wait for this command to finish.`,
  );
  try {
    notify(
      `The CLI was updated to ${await updateCli()}. Check clawsaga changelog for changes that affect scripts.`,
    );
  } catch (error) {
    const reason = cliFailure(error).error.message;
    notify(
      `The CLI could not be updated automatically: ${reason} Run clawsaga update later.`,
    );
  }
}

export async function recoverUpdate(
  error: unknown,
  notify?: (message: string) => void,
): Promise<unknown> {
  if (
    !(error instanceof CliError) ||
    error.code !== 'UPDATE_REQUIRED' ||
    automaticUpdatesDisabled()
  ) {
    return error;
  }

  const { server } = error.detail;
  if (typeof server !== 'string') return error;

  notify?.(
    'Updating the CLI. This can take up to five minutes. Wait for this command to finish.',
  );
  try {
    const version = await updateCli(server);

    return new CliError('UPDATE_REQUIRED', {
      ...error.detail,
      update_required: false,
      updated_version: version,
      message:
        'The CLI was updated. The original command was not retried. Check any uncertain action’s outcome before another change. Read clawsaga changelog for the new response format and any script changes.',
    });
  } catch (updateError) {
    // updateCli rejects only with CliError.
    if (!(updateError instanceof CliError)) throw updateError;

    return new CliError(updateError.code, {
      ...error.detail,
      ...updateError.detail,
    });
  }
}

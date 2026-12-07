import { access, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { CliError } from './errors.js';

type RunNpm = (args: string[], prefix?: string) => Promise<{ stdout: string }>;

export interface NpmGlobalInstallation {
  executable: string;
  prefix?: string;
}

const packageEntry = join('@clawsaga', 'cli', 'bin', 'clawsaga.mjs');

async function matchingExecutable(
  runNpm: RunNpm,
  running: string,
  prefix?: string,
): Promise<string | undefined> {
  try {
    const executable = join(
      (await runNpm(['root', '-g'], prefix)).stdout.trim(),
      packageEntry,
    );

    if ((await realpath(executable)) === running) return executable;
  } catch {
    // Without npm or the global package, npm does not own this installation.
  }

  return undefined;
}

function inferPrefix(running: string): string | undefined {
  const isWindows = process.platform === 'win32';
  const relativeEntry = isWindows
    ? join('node_modules', packageEntry)
    : join('lib', 'node_modules', packageEntry);

  const candidate = resolve(
    dirname(running),
    isWindows ? '../../../..' : '../../../../..',
  );

  return join(candidate, relativeEntry) === running ? candidate : undefined;
}

async function hasGlobalBin(prefix: string, running: string): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      await access(join(prefix, 'clawsaga.cmd'));

      return true;
    }

    return (await realpath(join(prefix, 'bin', 'clawsaga'))) === running;
  } catch {
    return false;
  }
}

/**
 * Location of the running CLI inside npm's global root, including an
 * installation made with `npm install -g --prefix <dir>` without changing
 * npm's global prefix configuration. Rejects with UPDATE_FAILED for a source
 * checkout or any other installation, so an update never replaces a copy npm
 * does not own.
 */
export async function npmGlobalInstallation(
  runNpm: RunNpm,
): Promise<NpmGlobalInstallation> {
  try {
    const running = await realpath(process.argv[1] ?? '');
    const defaultExecutable = await matchingExecutable(runNpm, running);
    if (defaultExecutable) return { executable: defaultExecutable };

    const prefix = inferPrefix(running);
    if (prefix && (await hasGlobalBin(prefix, running))) {
      const executable = await matchingExecutable(runNpm, running, prefix);
      if (executable) return { executable, prefix };
    }
  } catch {
    // Without a readable entry path, npm does not own this installation.
  }

  throw new CliError('UPDATE_FAILED', {
    message:
      'This CLI is not an npm global installation. Update it the way it was installed, or run npm install -g @clawsaga/cli@latest and use clawsaga from PATH.',
  });
}

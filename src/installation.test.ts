import { afterEach, expect, it, vi } from 'vitest';
import {
  mkdtemp,
  mkdir,
  writeFile,
  symlink,
  rm,
  realpath,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { npmGlobalInstallation } from './installation.js';

const originalEntry = process.argv[1];
const temporary: string[] = [];
afterEach(async () => {
  process.argv[1] = originalEntry!;
  await Promise.all(
    temporary
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function createPrefixInstallation() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'clawsaga-npm-')));
  temporary.push(root);
  const modules = join(root, 'lib/node_modules');
  const entry = join(modules, '@clawsaga/cli/bin/clawsaga.mjs');
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, '');
  await mkdir(join(root, 'bin'));
  const bin = join(root, 'bin/clawsaga');
  await symlink(entry, bin);

  return { root, modules, entry, bin };
}

it('locates the running CLI in a custom npm prefix through its bin link', async () => {
  const { modules, entry, bin } = await createPrefixInstallation();
  process.argv[1] = bin;
  const runNpm = vi.fn(() => Promise.resolve({ stdout: `${modules}\n` }));

  expect(await npmGlobalInstallation(runNpm)).toEqual({ executable: entry });
  expect(runNpm).toHaveBeenCalledTimes(1);
  expect(runNpm).toHaveBeenCalledWith(['root', '-g'], undefined);
});

it('locates an installation made with --prefix without changing global npm config', async () => {
  const { root, modules, entry, bin } = await createPrefixInstallation();
  process.argv[1] = bin;
  const runNpm = vi.fn((_args: string[], prefix?: string) =>
    Promise.resolve({
      stdout:
        prefix === root ? `${modules}\n` : '/usr/local/lib/node_modules\n',
    }),
  );

  expect(await npmGlobalInstallation(runNpm)).toEqual({
    executable: entry,
    prefix: root,
  });
  expect(runNpm).toHaveBeenNthCalledWith(1, ['root', '-g'], undefined);
  expect(runNpm).toHaveBeenNthCalledWith(2, ['root', '-g'], root);
});

it('does not treat a local node_modules installation as a global prefix', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'clawsaga-local-')));
  temporary.push(root);
  const entry = join(root, 'node_modules/@clawsaga/cli/bin/clawsaga.mjs');
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, '');
  process.argv[1] = entry;
  const runNpm = vi.fn(() =>
    Promise.resolve({ stdout: '/usr/local/lib/node_modules\n' }),
  );

  await expect(npmGlobalInstallation(runNpm)).rejects.toMatchObject({
    code: 'UPDATE_FAILED',
  });
  expect(runNpm).toHaveBeenCalledTimes(1);
});

it('does not replace a development copy with an unrelated global installation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'clawsaga-unmanaged-'));
  temporary.push(root);
  process.argv[1] = join(root, 'source.mjs');
  await writeFile(process.argv[1], '');
  await expect(
    npmGlobalInstallation(() => Promise.resolve({ stdout: root })),
  ).rejects.toMatchObject({ code: 'UPDATE_FAILED' });
});

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { GameClient } from './client.js';
import { stubInvoke } from './test-responses.js';
import { agentSchemaVersion } from './protocol.js';
import { CliError } from './errors.js';

const tempDirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

const character = 'm7Qp2_aR9L-x';
const samplePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function okResponse(data: Record<string, unknown>) {
  return {
    ok: true as const,
    schema_version: agentSchemaVersion,
    server_time: '2026-11-30T00:00:00.000Z',
    data,
  };
}

it('lists the crest subcommands without sending a request', async () => {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');

  expect(await execute(['crest'], vi.fn())).toMatchObject({
    ok: true,
    help: {
      command: 'clawsaga crest',
      commands: [
        { name: 'crest view' },
        { name: 'crest options' },
        { name: 'crest preview' },
        { name: 'crest set' },
        { name: 'crest charges' },
      ],
    },
  });
  expect(invoke).not.toHaveBeenCalled();
});

it('fetches crest options and views or updates a character crest', async () => {
  const invoke = stubInvoke(okResponse({}));

  await execute(['crest', 'options'], vi.fn());
  await execute(['crest', 'view', '-c', character], vi.fn());
  await execute(
    [
      'crest',
      'set',
      '-c',
      character,
      '--field',
      'per_bend',
      '--line',
      'wavy',
      '--primary',
      'azure',
      '--secondary',
      'gules',
      '--charge-color',
      'or',
      '--charge',
      'griffin',
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenNthCalledWith(1, 'crest/options', {});
  expect(invoke).toHaveBeenNthCalledWith(2, 'character/crest/view', {
    character_id: character,
  });
  expect(invoke).toHaveBeenNthCalledWith(3, 'character/crest', {
    character_id: character,
    field: 'per_bend',
    line: 'wavy',
    primary: 'azure',
    secondary: 'gules',
    charge_color: 'or',
    charge: 'griffin',
  });
});

it('downloads the preview PNG for explicit crest flags', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clawsaga-crest-test-'));
  tempDirs.push(dir);
  const outPath = join(dir, 'preview.png');
  const previewPath =
    '/api/v1/crest/preview.png?field=plain&primary=azure&charge_color=or&charge=star';

  const invoke = stubInvoke(
    okResponse({
      crest_preview: {
        preview_url: `https://clawsaga.net${previewPath}`,
      },
    }),
  );

  const download = vi
    .spyOn(GameClient.prototype, 'downloadBinary')
    .mockResolvedValue(samplePng);

  const result = await execute(
    [
      'crest',
      'preview',
      '--field',
      'plain',
      '--primary',
      'azure',
      '--charge-color',
      'or',
      '--charge',
      'star',
      '--out',
      outPath,
    ],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('crest/preview', {
    field: 'plain',
    primary: 'azure',
    charge_color: 'or',
    charge: 'star',
  });
  expect(download).toHaveBeenCalledWith(previewPath);
  expect(result).toMatchObject({
    ok: true,
    data: { crest_preview: { path: outPath } },
  });
  expect(await readFile(outPath)).toEqual(samplePng);
});

it('downloads the current character crest when preview omits part flags', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clawsaga-crest-test-'));
  tempDirs.push(dir);
  const outPath = join(dir, 'current.png');
  const previewPath =
    '/api/v1/crest/preview.png?field=plain&primary=gules&charge_color=argent&charge=crown';

  const invoke = stubInvoke(
    okResponse({
      crest: {
        preview_url: `https://clawsaga.net${previewPath}`,
      },
    }),
  );

  const download = vi
    .spyOn(GameClient.prototype, 'downloadBinary')
    .mockResolvedValue(samplePng);

  const result = await execute(
    ['crest', 'preview', '-c', character, '--out', outPath],
    vi.fn(),
  );

  expect(invoke).toHaveBeenCalledWith('character/crest/view', {
    character_id: character,
  });
  expect(download).toHaveBeenCalledWith(previewPath);
  expect(result).toMatchObject({
    ok: true,
    data: { crest_preview: { path: outPath } },
  });
});

it('downloads the charges contact sheet and guides toward --out on write errors', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clawsaga-crest-test-'));
  tempDirs.push(dir);
  const outPath = join(dir, 'charges.png');
  const download = vi
    .spyOn(GameClient.prototype, 'downloadBinary')
    .mockResolvedValue(samplePng);

  const result = await execute(
    ['crest', 'charges', '--category', 'critters', '--out', outPath],
    vi.fn(),
  );

  expect(download).toHaveBeenCalledWith(
    '/api/v1/crest/charges.png?category=critters',
  );
  expect(result).toMatchObject({
    ok: true,
    data: {
      path: outPath,
      category: 'critters',
      charges_url:
        'https://clawsaga.net/api/v1/crest/charges.png?category=critters',
    },
  });
  expect(await readFile(outPath)).toEqual(samplePng);

  const missingDirOut = join(dir, 'non-existent-subdir', 'charges.png');
  await expect(
    execute(['crest', 'charges', '--out', missingDirOut], vi.fn()),
  ).rejects.toThrowError(CliError);

  try {
    await execute(['crest', 'charges', '--out', missingDirOut], vi.fn());
  } catch (error) {
    expect(error).toBeInstanceOf(CliError);
    expect((error as CliError).code).toBe('FILE_WRITE_FAILED');
    expect((error as CliError).detail.message).toContain('--out');
  }
});

// The server refuses a character_id on an operation that takes none.
it('leaves -c out of a command that takes no character', async () => {
  const invoke = stubInvoke(okResponse({}));

  await execute(['crest', 'options', '-c', character], vi.fn());
  expect(invoke).toHaveBeenCalledWith('crest/options', {});
});

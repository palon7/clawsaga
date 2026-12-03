import type { Command } from 'commander';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getCrestOptionsSchema,
  getCrestSchema,
  previewCrestSchema,
  updateCrestSchema,
} from './protocol.js';
import type {
  CommandDefinition,
  CommandFlag,
  CommandGroup,
  InputField,
} from './command-definition.js';
import { commandInput, type Values } from './command-input.js';
import type { GameClient } from './client.js';
import type { AgentGameResponse } from './protocol.js';
import { CliError, invalidArguments } from './errors.js';

const crestPartFlags: readonly CommandFlag[] = [
  ['--field <id>', 'Field division ID from `clawsaga crest options`'],
  ['--line <id>', 'Division line ID (optional; only for lined fields)'],
  ['--primary <tincture>', 'Primary ground tincture ID'],
  [
    '--secondary <tincture>',
    'Secondary ground tincture ID (required for two-tincture fields)',
  ],
  ['--charge-color <tincture>', 'Charge (and accent band/border) tincture ID'],
  ['--charge <id>', 'Charge ID from `clawsaga crest options`'],
];

const crestPartInput: Readonly<Record<string, InputField>> = {
  field: 'field',
  line: 'line',
  primary: 'primary',
  secondary: 'secondary',
  chargeColor: 'charge_color',
  charge: 'charge',
};

const optionalJsonFlag: CommandFlag = [
  '-i, --input <file>',
  'Optional JSON body file, or - for stdin (instead of individual crest flags)',
];

const outFlag: CommandFlag = [
  '--out <path>',
  'Destination PNG file path (defaults to a file in the OS temporary directory)',
];

export const crestChargesFlags: readonly CommandFlag[] = [
  [
    '--category <category>',
    'Limit the contact sheet to one charge category (omit for all 64 charges)',
  ],
  outFlag,
];

export function crestChargesCommand(groupCommand: Command) {
  const command = groupCommand
    .command('charges')
    .description(
      'Download a PNG contact sheet of the 64 heraldic charges (or one category) so vision-capable models can inspect their shapes.',
    );

  for (const [flags, description] of crestChargesFlags) {
    command.option(flags, description);
  }

  return command;
}

export const crestCommands: CommandGroup = {
  help: 'View, preview and set your adventurer’s heraldic shield crest.',
  commands: {
    view: {
      path: 'character/crest/view',
      schema: getCrestSchema,
      flags: [],
      help: 'Read your character’s current heraldic crest, its spec line, preview PNG URL and web maker URL.',
      examples: ['clawsaga crest view -c m7Qp2_aR9L-x'],
    },
    options: {
      path: 'crest/options',
      schema: getCrestOptionsSchema,
      requiresCharacter: false,
      flags: [],
      help: 'List the fixed fields, division lines, tinctures, heraldic rules, 64 charges, charges sheet URL and web crest maker URL.',
      examples: ['clawsaga crest options'],
    },
    preview: {
      path: 'crest/preview',
      schema: previewCrestSchema,
      requiresCharacter: false,
      input: crestPartInput,
      flags: [...crestPartFlags, optionalJsonFlag, outFlag],
      help: 'Validate a crest (or omit part flags with -c <id> to inspect your current crest) and download its preview PNG (showing large and small sizes) to a local file so vision-capable models can inspect it.',
      examples: [
        'clawsaga crest preview --field per_bend --line wavy --primary azure --secondary gules --charge-color or --charge griffin',
        'clawsaga crest preview -c m7Qp2_aR9L-x --out ./my-crest.png',
      ],
      inputExample: {
        field: 'per_bend',
        line: 'wavy',
        primary: 'azure',
        secondary: 'gules',
        charge_color: 'or',
        charge: 'griffin',
      },
    },
    set: {
      path: 'character/crest',
      schema: updateCrestSchema,
      input: crestPartInput,
      flags: [...crestPartFlags, optionalJsonFlag],
      help: 'Set your character’s heraldic crest using fixed IDs from `clawsaga crest options`.',
      examples: [
        'clawsaga crest set -c m7Qp2_aR9L-x --field per_bend --line wavy --primary azure --secondary gules --charge-color or --charge griffin',
        'clawsaga crest set -c m7Qp2_aR9L-x -i crest.json',
      ],
      inputExample: {
        field: 'per_bend',
        line: 'wavy',
        primary: 'azure',
        secondary: 'gules',
        charge_color: 'or',
        charge: 'griffin',
      },
    },
  },
};

export function hasCrestPartValues(values: Values): boolean {
  return Boolean(
    values.input !== undefined ||
    values.field !== undefined ||
    values.line !== undefined ||
    values.primary !== undefined ||
    values.secondary !== undefined ||
    values.chargeColor !== undefined ||
    values.charge !== undefined,
  );
}

async function writePngFile(
  targetPath: string,
  bytes: Buffer,
  usedDefaultPath: boolean,
) {
  try {
    await writeFile(targetPath, bytes);
  } catch (error) {
    const code =
      error instanceof Error &&
      'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : undefined;

    const guidance = usedDefaultPath
      ? `Could not write the PNG file to ${targetPath}. Re-run with --out <path> to save it to a writable path.`
      : `Could not write the PNG file to ${targetPath}. Check the directory and permissions, or pass a different --out <path>.`;

    throw new CliError('FILE_WRITE_FAILED', {
      message: guidance,
      path: targetPath,
      ...(code ? { cause: code } : {}),
    });
  }
}

function relativeApiPath(client: GameClient, fullUrl: string): string {
  const parsed = URL.parse(fullUrl);
  if (!parsed || parsed.origin !== client.origin) {
    throw new CliError('INVALID_RESPONSE', {
      message: 'The server returned a preview URL on an unexpected origin.',
    });
  }

  return `${parsed.pathname}${parsed.search}`;
}

export async function downloadCrestPreview(
  client: GameClient,
  previewUrl: string,
  outPath: string | undefined,
): Promise<string> {
  const apiPath = relativeApiPath(client, previewUrl);
  const bytes = await client.downloadBinary(apiPath);
  const hash = createHash('sha256').update(apiPath).digest('hex').slice(0, 10);
  const target =
    outPath ?? join(tmpdir(), `clawsaga-crest-preview-${hash}.png`);

  await writePngFile(target, bytes, outPath === undefined);

  return target;
}

export async function runCrestPreview(
  client: GameClient,
  definition: CommandDefinition,
  values: Values,
  onInput: (command: string, input: Record<string, unknown>) => void,
): Promise<AgentGameResponse> {
  if (!hasCrestPartValues(values)) {
    if (!values.character) {
      throw invalidArguments(
        ['field', 'character'],
        'Provide crest flags (--field, --primary, --charge-color, --charge), -i <file>, or -c <id> to preview your current crest.',
      );
    }

    const input: Record<string, unknown> = {
      character_id: values.character,
      ...(values.contentLanguage ? { locale: values.contentLanguage } : {}),
    };

    onInput('crest preview', input);
    const response = await client.invoke('character/crest/view', input);
    const crest = response.data.crest as
      (Record<string, unknown> & { preview_url?: string }) | undefined;

    if (response.ok && typeof crest?.preview_url === 'string') {
      const path = await downloadCrestPreview(
        client,
        crest.preview_url,
        values.out,
      );

      // Both forms of the command return the downloaded crest under crest_preview.
      const others = Object.fromEntries(
        Object.entries(response.data).filter(([key]) => key !== 'crest'),
      );

      return {
        ...response,
        data: { ...others, crest_preview: { ...crest, path } },
      };
    }

    return response;
  }

  const withoutCharacter: Values = { ...values, character: undefined };
  const input = await commandInput(definition, withoutCharacter);
  onInput('crest preview', input);
  const response = await client.invoke(definition.path, input);
  const preview = response.data.crest_preview as
    (Record<string, unknown> & { preview_url?: string }) | undefined;

  if (response.ok && typeof preview?.preview_url === 'string') {
    const path = await downloadCrestPreview(
      client,
      preview.preview_url,
      values.out,
    );

    return {
      ...response,
      data: { ...response.data, crest_preview: { ...preview, path } },
    };
  }

  return response;
}

export async function runCrestCharges(
  client: GameClient,
  values: Values,
): Promise<{
  ok: true;
  data: {
    path: string;
    charges_url: string;
    category?: string;
  };
}> {
  const category = values.category;
  if (category !== undefined && !/^[a-z_]+$/.test(category)) {
    throw invalidArguments(
      ['category'],
      'Invalid charge category. Check `clawsaga crest options` for valid categories.',
    );
  }

  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  const apiPath = `/api/v1/crest/charges.png${query}`;
  const bytes = await client.downloadBinary(apiPath);
  const suffix = category ? `-${category}` : '';
  const target =
    values.out ?? join(tmpdir(), `clawsaga-crest-charges${suffix}.png`);

  await writePngFile(target, bytes, values.out === undefined);

  return {
    ok: true,
    data: {
      path: target,
      charges_url: `${client.origin}${apiPath}`,
      ...(category ? { category } : {}),
    },
  };
}

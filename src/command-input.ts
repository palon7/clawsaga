import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { CliError, invalidArguments } from './errors.js';
import type { CommandDefinition } from './command-definition.js';

export const optionsSchema = z.object({
  server: z.string(),
  allowInsecureHttp: z.boolean().optional(),
  contentLanguage: z.enum(['ja', 'en']).optional(),
  character: z.string().optional(),
  name: z.string().optional(),
  discriminator: z.string().optional(),
  cursor: z.string().optional(),
  to: z.string().optional(),
  full: z.boolean().optional(),
  estimate: z.boolean().optional(),
  people: z.boolean().optional(),
  online: z.boolean().optional(),
  here: z.boolean().optional(),
  weather: z.boolean().optional(),
  activity: z.string().optional(),
  input: z.string().optional(),
  include: z.string().optional(),
  location: z.string().optional(),
  item: z.string().optional(),
  bait: z.string().optional(),
  until: z.string().optional(),
  recipe: z.string().optional(),
  outputItem: z.string().optional(),
  skill: z.string().optional(),
  count: z.string().optional(),
  quantity: z.string().optional(),
  maxFeePerLot: z.string().optional(),
  maxPayment: z.string().optional(),
  request: z.string().optional(),
  wait: z.boolean().optional(),
  instance: z.string().optional(),
  includeValuable: z.boolean().optional(),
  method: z.enum(['kit', 'npc']).optional(),
  enemy: z.string().optional(),
  preset: z.string().optional(),
  practice: z.boolean().optional(),
  job: z.string().optional(),
  drop: z.string().optional(),
  offer: z.string().optional(),
  fixedQuest: z.string().optional(),
  goal: z.string().optional(),
  commitFaction: z.boolean().optional(),
  quest: z.string().optional(),
  journal: z.string().optional(),
  article: z.string().optional(),
  author: z.string().optional(),
  entry: z.string().optional(),
  // `guide --query` takes several words without quotes; the others take one value.
  query: z
    .union([
      z.string(),
      z.array(z.string()).transform((words) => words.join(' ')),
    ])
    .optional(),
  with: z.string().optional(),
  unreadOnly: z.boolean().optional(),
  activeOnly: z.boolean().optional(),
  claimed: z.boolean().optional(),
  sent: z.boolean().optional(),
  limit: z.string().optional(),
  before: z.string().optional(),
  beforeThread: z.string().optional(),
  after: z.string().optional(),
  by: z.string().optional(),
  id: z.string().optional(),
  offerVersion: z.string().optional(),
  topic: z.string().optional(),
  date: z.string().optional(),
  category: z.string().optional(),
  threadLanguage: z.string().optional(),
  authoredBySelf: z.boolean().optional(),
  participatedBySelf: z.boolean().optional(),
  sort: z.string().optional(),
  thread: z.string().optional(),
  town: z.string().optional(),
  kind: z.string().optional(),
  slot: z.string().optional(),
  room: z.string().optional(),
  record: z.string().optional(),
  clear: z.boolean().optional(),
  owner: z.string().optional(),
  renting: z.string().optional(),
  furnaceFee: z.string().optional(),
  forgeFee: z.string().optional(),
  workshopFee: z.string().optional(),
  alchemyFee: z.string().optional(),
  guestFee: z.string().optional(),
  dormitoryFee: z.string().optional(),
  infirmaryFee: z.string().optional(),
  infirmaryMemberFee: z.string().optional(),
  infirmaryTier: z.string().optional(),
  dishes: z.string().optional(),
  memberFee: z.string().optional(),
  visitorFee: z.string().optional(),
  text: z.string().optional(),
  description: z.string().optional(),
  items: z.string().optional(),
  itemIds: z.string().optional(),
  gold: z.string().optional(),
  quality: z.string().optional(),
  allowQuality: z.string().optional(),
  useFine: z.boolean().optional(),
  rush: z.boolean().optional(),
  levels: z.string().optional(),
  maxPrice: z.string().optional(),
  minDurability: z.string().optional(),
  unitPrice: z.string().optional(),
  instant: z.boolean().optional(),
  source: z.string().optional(),
  price: z.string().optional(),
  order: z.string().optional(),
  listing: z.string().optional(),
  section: z.string().optional(),
  tier: z.string().optional(),
  number: z.string().optional(),
  field: z.string().optional(),
  line: z.string().optional(),
  primary: z.string().optional(),
  secondary: z.string().optional(),
  chargeColor: z.string().optional(),
  charge: z.string().optional(),
  out: z.string().optional(),
  dungeon: z.string().optional(),
  layer: z.string().optional(),
  level: z.string().optional(),
  code: z.string().optional(),
  channel: z.string().optional(),
  set: z.string().optional(),
  auto: z.string().optional(),
  targets: z.string().optional(),
  target: z.string().optional(),
  step: z.string().optional(),
  remove: z.string().optional(),
  disband: z.boolean().optional(),
  tag: z.string().optional(),
  boost: z.string().optional(),
  member: z.string().optional(),
  role: z.string().optional(),
  withdrawItems: z.string().optional(),
  orderCraft: z.string().optional(),
  spendVaultGold: z.string().optional(),
  setPrices: z.string().optional(),
  editDisplaysAndRecords: z.string().optional(),
  postRequests: z.string().optional(),
  dailyVaultLimit: z.string().optional(),
  audience: z.string().optional(),
  boards: z.string().optional(),
  recipient: z.string().optional(),
  hours: z.string().optional(),
  lots: z.string().optional(),
  tail: z.string().optional(),
  attempt: z.string().optional(),
  for: z.string().optional(),
  new: z.boolean().optional(),
});

export type Values = z.infer<typeof optionsSchema>;

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The server checks the body limit; this only bounds what the CLI buffers.
const maxStdinLength = 128 * 1024;

async function readStdin() {
  process.stdin.setEncoding('utf8');
  let text = '';
  for await (const chunk of process.stdin) {
    text += String(chunk);
    if (text.length > maxStdinLength) {
      throw new CliError('INVALID_INPUT_FILE', {
        message: 'Standard input is longer than 128 KiB.',
      });
    }
  }

  return text;
}

async function readInputText(file: string) {
  if (file === '-') return readStdin();

  try {
    return await readFile(file, 'utf8');
  } catch {
    throw new CliError('INVALID_INPUT_FILE', {
      message: `Could not read the input file ${file}.`,
    });
  }
}

async function readJsonFile(file: string): Promise<unknown> {
  const text = await readInputText(file);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new CliError('INVALID_INPUT_FILE', {
      message: `The input is not valid JSON: ${String(error)}. If a string contains a line break, write it as \\n.`,
    });
  }
}

/** The flag as typed for a commander option key: `--max-price` for `maxPrice`. */
export function flagName(option: string) {
  return `--${option.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * Converts a numeric flag after checking only its form: every numeric field the
 * CLI sends is a non-negative integer. The server checks the allowed range.
 */
export function integerFlag(option: string, value: string | boolean) {
  const number = Number(value);
  if (
    typeof value !== 'string' ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(number)
  ) {
    throw invalidArguments(
      [option],
      `${flagName(option)} must be a non-negative integer.`,
    );
  }

  return number;
}

/** Builds the request body from `--input` or from the command's flags. */
export async function commandInput(
  definition: CommandDefinition,
  values: Values,
): Promise<Record<string, unknown>> {
  return values.input
    ? bodyFileInput(definition, values, values.input)
    : flagInput(definition, values);
}

async function bodyFileInput(
  definition: CommandDefinition,
  values: Values,
  file: string,
) {
  const fileBody = await readJsonFile(file);
  if (!isJsonObject(fileBody)) {
    throw new CliError('INVALID_INPUT_FILE', {
      message: 'The input must be a JSON object.',
    });
  }

  const body = definition.bodyInput?.(values, fileBody) ?? fileBody;

  return {
    ...(definition.autoRequestId ? { request_id: values.request } : {}),
    ...body,
    ...(sendsCharacter(definition, values)
      ? { character_id: values.character }
      : {}),
    ...(values.contentLanguage ? { locale: values.contentLanguage } : {}),
  };
}

/**
 * Whether the input carries -c. A command that takes no character ignores it,
 * because the server refuses a character_id it does not accept.
 */
function sendsCharacter(definition: CommandDefinition, values: Values) {
  return Boolean(values.character) && definition.requiresCharacter !== false;
}

function flagInput(definition: CommandDefinition, values: Values) {
  const input: Record<string, unknown> = {};
  const locale = values.contentLanguage ?? definition.defaultLocale;
  if (locale) input.locale = locale;
  if (sendsCharacter(definition, values)) {
    input.character_id = values.character;
  }

  const provided: Record<string, string | boolean | undefined> = values;
  for (const [option, field] of Object.entries(definition.input ?? {})) {
    const value = provided[option];
    if (value === undefined) continue;
    const [key, conversion] = typeof field === 'string' ? [field] : field;
    if (conversion === 'number') {
      input[key] = integerFlag(option, value);
    } else if (conversion === 'list') {
      input[key] = splitList(option, String(value));
    } else {
      input[key] = value;
    }
  }

  if (definition.autoRequestId) input.request_id = values.request;
  definition.buildInput?.(values, input);

  return input;
}

/**
 * Splits a list flag such as `--to a,b,c` into its entries. Whitespace also
 * separates entries: PowerShell reads an unquoted `a,b,c` as an array, and
 * agents reported it reaching the CLI as the single value `a b c`. No list
 * entry contains whitespace. Throws when a comma leaves an empty entry at
 * either end.
 */
export function splitList(option: string, value: string) {
  const entries = value.trim().split(/[\s,]+/);
  if (entries.includes('')) {
    throw invalidArguments(
      [option],
      `--${option} takes values separated by commas, without a comma at either end.`,
    );
  }

  return entries;
}

/** A `buildInput` that rejects the flags unless exactly one of `fields` is given. */
export function exactlyOne(fields: (keyof Values)[], message: string) {
  return (values: Values) => {
    if (fields.filter((field) => values[field] !== undefined).length !== 1) {
      throw invalidArguments(fields, message);
    }
  };
}

export function repeatCount(
  requestIdPerLot: boolean,
  values: Values,
  requestedId: string | undefined,
) {
  const count = values.count === undefined ? 1 : Number(values.count);
  if (!Number.isSafeInteger(count) || count < 1) {
    throw invalidArguments(
      ['count'],
      '--count must be a positive safe integer.',
    );
  }

  if (requestIdPerLot && requestedId !== undefined && count !== 1) {
    throw invalidArguments(
      ['request'],
      '--request retries a single lot; use --count 1 or omit --request.',
    );
  }

  if (values.wait === false && count !== 1) {
    throw invalidArguments(
      ['count'],
      '--no-wait starts one activity; use --count 1 or omit --count.',
    );
  }

  return count;
}

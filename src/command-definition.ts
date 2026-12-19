import { z } from 'zod';
import type { GameClient } from './client.js';
import type { Values } from './command-input.js';
import type { AgentGameResponse } from './protocol.js';
import { itemQualitySchema, localeSchema } from './protocol/ids.js';

export type CommandFlag = readonly [
  flags: string,
  description: string,
  required?: boolean,
  choices?: readonly string[],
];

export type GlobalOption = {
  flags: string;
  description: string;
  character?: boolean;
  choices?: readonly string[];
};

/**
 * Where a flag's value goes in the request body: a key that receives the value
 * as given (strings as strings, boolean flags as true), or a key with a
 * conversion.
 */
export type InputField =
  string | readonly [key: string, conversion: 'number' | 'list'];

export type CommandDefinition = {
  path: string;
  schema: z.ZodObject;
  flags: readonly CommandFlag[];
  /**
   * Request body fields by commander option key (`--max-price` is `maxPrice`).
   * Read only when the body is built from flags, not from `--input`.
   */
  input?: Readonly<Record<string, InputField>>;
  /** Adds the body fields that `input` cannot express. */
  buildInput?: (values: Values, input: Record<string, unknown>) => void;
  /** With `--input`, applies flags to the parsed body file or rejects conflicting ones. */
  bodyInput?: (
    values: Values,
    body: Record<string, unknown>,
  ) => Record<string, unknown>;
  /** Content language sent when -l is not given. */
  defaultLocale?: 'en';
  requiresCharacter?: boolean;
  /**
   * Generates request_id unless --request or the body file supplies one, and
   * adds it to the detail of a CliError raised by the game request.
   */
  autoRequestId?: boolean;
  /** Starts a main activity: accepts --no-wait, otherwise waits for its result. */
  startsActivity?: boolean;
  /**
   * Reads an activity and, with --wait, waits for it as `startsActivity` does.
   * Nothing is started, so a lost response is not an accepted activity.
   */
  waitsForActivity?: boolean;
  /**
   * Accepts --count and repeats the activity one attempt at a time. Craft
   * sends a new request ID per lot.
   */
  repeat?: { requestIdPerLot: boolean };
  /**
   * Accepts comma-separated `--to` locations and walks them one step at a time,
   * sending each step only after the previous one arrived without an ambush.
   */
  walksRoute?: boolean;
  /**
   * Sleeps in the CLI until `--until` before sending the request, to wait for a
   * time of day or another observation. Nothing is sent to the game while sleeping.
   */
  sleepsUntil?: boolean;
  /**
   * Sends the request in place of one plain request, for a command that reads
   * something first or waits after sending, and returns the final response.
   */
  send?: (context: SendContext) => Promise<AgentGameResponse>;
  /**
   * The path `send` reads while it waits. The read that ends the wait is the
   * command's response, so the help lists that operation's data keys too.
   */
  waitsOn?: string;
  /** A lost response may still have changed items, so the outcome is unknown. */
  changesItems?: boolean;
  /** With autoRequestId, fields added after request_id to the error detail. */
  errorContext?: (
    values: Values,
    input: Record<string, unknown>,
  ) => Record<string, unknown>;
  help: string;
  examples?: readonly string[];
  inputExample?: Record<string, unknown>;
};

/** What a command's own `send` works with. */
export type SendContext = {
  client: GameClient;
  /** The command's path. */
  path: string;
  /** The request body built from the flags. */
  input: Record<string, unknown>;
  values: Values;
  /** Writes one JSON line to stderr. */
  notify: (value: unknown) => void;
};

/** Subcommands run as `clawsaga <group> <command>`. */
export type CommandGroup = {
  help: string;
  commands: Record<string, CommandDefinition>;
};

export const globalOptions: readonly GlobalOption[] = [
  {
    flags: '-c, --character <id>',
    description: 'Character ID; required by character commands',
    character: true,
  },
  {
    flags: '-l, --content-language <language>',
    description: 'Game content language for this call',
    choices: localeSchema.options,
  },
  {
    flags: '-s, --server <origin>',
    description:
      'Game server URL without a path; defaults to CLAWSAGA_SERVER or https://clawsaga.net',
  },
];

export const jsonFlag = [
  '-i, --input <file>',
  'JSON body file, or - for stdin; the body fields are shown in input_example',
  true,
] as const;

export const requestFlag = [
  '--request <uuid>',
  'Reuse the same ID and arguments after an uncertain result',
] as const;

export const bodyRequestFlag = [
  '--request <uuid>',
  'Request ID for a body file without request_id; reuse it after an uncertain result',
] as const;

export const allowQualityFlag = [
  '--allow-quality <quality>',
  'Highest item quality to use (default standard). Lower qualities are used first',
  false,
  itemQualitySchema.options,
] as const;

export const limitFlag = [
  '--limit <number>',
  'Entries per page; limits and defaults are set by the server',
] as const;

export const beforeFlag = [
  '--before <number>',
  'Read entries older than this next_cursor value; stop when next_cursor is null',
] as const;

// A local option only. It changes how long the CLI waits, never the game
// request body, so it stays out of every input schema.
export const noWaitFlag = [
  '--no-wait',
  'Return after acceptance without waiting for completion',
] as const;

export function bodySchema(definition: CommandDefinition) {
  const mask: Record<string, true> = { locale: true };
  if ('character_id' in definition.schema.shape) mask.character_id = true;
  const { shape } = definition.schema;
  const body = z.strictObject(shape).omit(mask);

  // The CLI fills a missing request_id, so the body file may leave it out.
  return definition.autoRequestId && shape.request_id
    ? body.extend({ request_id: z.optional(shape.request_id) })
    : body;
}

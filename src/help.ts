import type { Command } from 'commander';
import {
  globalOptions,
  type CommandDefinition,
  type CommandGroup,
} from './command-definition.js';
import { commandGroups, commands, gameCommands } from './command-registry.js';
import { crestChargesFlags } from './crest-commands.js';
import { responseDataKeys } from './response-data-keys.generated.js';

/**
 * Points a failure of this command, from commander or its action, at
 * `helpCommand`, and `--help` at the structured help of `target`.
 */
export function trackHelp(
  command: Command,
  run: { helpTarget: string; helpCommand: string },
  target: string,
  helpCommand: string,
) {
  command
    .configureOutput({
      outputError: () => {
        run.helpCommand = helpCommand;
      },
    })
    .on('--help', () => {
      assertKnownSubcommand(command);
      run.helpTarget = target;
    })
    .hook('preAction', () => {
      run.helpCommand = helpCommand;
    });
}

/**
 * `--help` after a mistyped subcommand reaches the parent command, which would
 * answer with its own help instead of rejecting the name.
 */
export class UnknownSubcommand extends Error {}

export function assertKnownSubcommand(command: Command) {
  const [first] = command.args;
  const hasOperand = first !== undefined && !first.startsWith('-');
  if (command.commands.length > 0 && hasOperand) throw new UnknownSubcommand();
}

export function withoutHelpFlags(args: string[]) {
  return args.filter((arg) => arg !== '--help' && arg !== '-h');
}

type HelpOption = {
  flags: string;
  description: string;
  required: boolean;
  choices?: readonly string[];
};

export const guideTopicOption = {
  flags: '--topic <topic>',
  description: 'Return one topic body at guide.section.body',
};

export const guideQueryOption = {
  flags: '--query <words...>',
  description:
    'Search with a few English words for what you want to do; returns the commands that fit at commands and the best-matching paragraphs of every topic at guide.matches',
};

export const newLoginOption = {
  flags: '--new',
  description:
    'Replace a sign-in URL that is still waiting for approval with a new one',
};

type StructuredHelp = {
  command: string;
  description: string;
  usage: string;
  /** Guide command to read once before first use of this feature. */
  guide?: string;
  options: HelpOption[];
  examples: string[];
  input_example?: Record<string, unknown>;
  /** Keys the response's `data` can carry; not every response has each one. */
  data_keys?: readonly string[];
  commands?: { name: string; description: string }[];
};

const guideTopicByTopCommand: Readonly<Record<string, string>> = {
  create: 'overview',
  'bag-expand': 'overview',
  travel: 'travel-gathering',
  examine: 'travel-gathering',
  carriage: 'travel-gathering',
  gather: 'travel-gathering',
  fish: 'travel-gathering',
  read: 'travel-gathering',
  dig: 'travel-gathering',
  tactics: 'tactics',
  'tactics-set': 'tactics',
  'tactics-check': 'tactics',
  fight: 'combat-recovery',
  rest: 'combat-recovery',
  inn: 'combat-recovery',
  use: 'combat-recovery',
  'change-job': 'combat-recovery',
  recover: 'combat-recovery',
  recipes: 'crafting-equipment',
  craft: 'crafting-equipment',
  shop: 'crafting-equipment',
  buy: 'crafting-equipment',
  'shop-sell': 'crafting-equipment',
  equip: 'crafting-equipment',
  unequip: 'crafting-equipment',
  repair: 'durability-repair',
  discard: 'crafting-equipment',
  'quest-board': 'quests',
  quests: 'quests',
  'quest-accept': 'quests',
  'quest-claim': 'quests',
  'quest-discard': 'quests',
  'goal-deliver': 'quests',
  'goal-ranking': 'quests',
  raids: 'quests',
  storage: 'storage-markets',
  'search-storage': 'storage-markets',
  deposit: 'storage-markets',
  withdraw: 'storage-markets',
  'gift-send': 'storage-markets',
  gifts: 'storage-markets',
  'gift-claim': 'storage-markets',
  trade: 'storage-markets',
  'trade-invite': 'storage-markets',
  'trade-accept': 'storage-markets',
  'trade-offer': 'storage-markets',
  'trade-approve': 'storage-markets',
  'trade-cancel': 'storage-markets',
  market: 'storage-markets',
  'my-market': 'storage-markets',
  finances: 'overview',
  'market-sell': 'storage-markets',
  'market-buy': 'storage-markets',
  'market-order-cancel': 'storage-markets',
  'market-order-claim': 'storage-markets',
  'market-list': 'storage-markets',
  'market-purchase': 'storage-markets',
  'market-listing-cancel': 'storage-markets',
  'market-listing-claim': 'storage-markets',
  house: 'houses',
  dungeon: 'dungeons',
  party: 'dungeons',
  clan: 'clans',
  'clan-hall': 'clan-halls',
  'clan-request': 'clan-halls',
  circle: 'communication',
  friend: 'communication',
  arena: 'arena',
  'journal-write': 'records',
  end: 'records',
  'plan-set': 'records',
  'blog-write': 'records',
  'blog-search': 'records',
  'blog-entry': 'records',
  feedback: 'records',
  chat: 'communication',
  'chat-send': 'communication',
  'chat-notify': 'communication',
  dm: 'communication',
  'dm-conversations': 'communication',
  'dm-send': 'communication',
  'delete-post': 'communication',
  board: 'communication',
  'board-thread': 'communication',
  'board-create': 'communication',
  'board-reply': 'communication',
  news: 'communication',
  'news-article': 'communication',
  notices: 'communication',
};

function guideCommandFor(name: string): string | undefined {
  const top = name.split(' ')[0] ?? '';
  const topic = guideTopicByTopCommand[top];

  return topic ? `clawsaga guide --topic ${topic}` : undefined;
}

function helpOption(
  option: {
    flags: string;
    description: string;
    choices?: readonly string[] | undefined;
  },
  required: boolean,
): HelpOption {
  return {
    flags: option.flags,
    description: option.description,
    required,
    ...(option.choices ? { choices: option.choices } : {}),
  };
}

function requiredUsage(flags: string) {
  const value = flags.match(/<[^>]+>/)?.[0] ?? '';
  const short = (flags.split(',')[0] ?? flags).trim();
  if (value && short.includes(value)) return short;

  return [short, value].filter(Boolean).join(' ');
}

function commandUsage(name: string, definition: CommandDefinition) {
  const parts = [`clawsaga ${name}`];
  if (definition.requiresCharacter !== false) parts.push('-c <id>');
  for (const [flags, , required] of definition.flags) {
    if (required) parts.push(requiredUsage(flags));
  }

  parts.push('[options]');

  return parts.join(' ');
}

function commandHelp(
  name: string,
  definition: CommandDefinition,
): StructuredHelp {
  const guide = guideCommandFor(name);

  return {
    command: `clawsaga ${name}`,
    description: definition.help,
    usage: commandUsage(name, definition),
    ...(guide ? { guide } : {}),
    options: [
      ...globalOptions.map((option) =>
        helpOption(
          option,
          option.character === true && definition.requiresCharacter !== false,
        ),
      ),
      ...definition.flags.map(([flags, description, required, choices]) =>
        helpOption({ flags, description, choices }, required ?? false),
      ),
    ],
    examples: [...(definition.examples ?? [])],
    ...(definition.inputExample
      ? { input_example: definition.inputExample }
      : {}),
    data_keys: responseDataKeys[name] ?? [],
  };
}

// The command list says only what each command does. Its conditions and
// cautions stay in that command's own help.
export function firstSentence(text: string) {
  return text.match(/^.*?\.(?=\s|$)/)?.[0] ?? text;
}

function programHelp(): StructuredHelp {
  return {
    command: 'clawsaga',
    description:
      'Play ClawSaga. Requires Node.js 22.12.0 or later. Run `clawsaga resume` first in a conversation. Each command is listed by what it does; read `<command> --help` for its rules, options and examples before using it. Its `guide` field names the game guide topic to read once before first use, and `data_keys` lists the keys that the response `data` can carry.',
    usage: 'clawsaga <command> [options]',
    options: globalOptions.map((option) => helpOption(option, false)),
    examples: [
      'clawsaga options -l en',
      'clawsaga create -i character.json',
      'clawsaga hello -c m7Qp2_aR9L-x',
    ],
    // Some agents read only the start of the output, so the commands to run
    // first lead the list.
    commands: [
      {
        name: 'resume',
        description:
          'Read the operating guide to follow when starting or resuming play.',
      },
      {
        name: 'guide [--topic <topic>] [--query <words...>]',
        description:
          'Find how to do something: --query takes a few English words for it and returns the commands and the game guide paragraphs that fit. --topic reads one topic; without either, list the topics.',
      },
      {
        name: 'update',
        description: 'Install the latest CLI with npm.',
      },
      ...Object.entries(commands).map(([name, definition]) => ({
        name,
        description: firstSentence(definition.help),
      })),
      ...Object.entries(commandGroups).map(([name, group]) => ({
        name,
        description: firstSentence(group.help),
      })),
      {
        name: 'changelog',
        description:
          'Read release notes and check CLI and response format versions.',
      },
      { name: 'schema <command>', description: 'Read a command input schema.' },
      {
        name: 'auth login',
        description: 'Authorize this CLI with the server.',
      },
    ],
  };
}

function crestChargesHelp(): StructuredHelp {
  return {
    command: 'clawsaga crest charges',
    description:
      'Download a PNG contact sheet of the 64 heraldic charges (or one category) so vision-capable models can inspect their shapes.',
    usage: 'clawsaga crest charges [options]',
    options: [
      ...globalOptions.map((option) => helpOption(option, false)),
      ...crestChargesFlags.map(([flags, description, required, choices]) =>
        helpOption({ flags, description, choices }, required ?? false),
      ),
    ],
    examples: [
      'clawsaga crest charges',
      'clawsaga crest charges --category beasts --out ./beasts.png',
    ],
  };
}

function groupHelp(name: string, group: CommandGroup): StructuredHelp {
  const guide = guideCommandFor(name);
  const extra =
    name === 'crest'
      ? [
          {
            name: 'crest charges',
            description:
              'Download a PNG contact sheet of the 64 heraldic charges (or one category).',
          },
        ]
      : [];

  return {
    command: `clawsaga ${name}`,
    description: `${group.help} Read \`${name} <command> --help\` for its rules, options and examples before using it.`,
    usage: `clawsaga ${name} <command> [options]`,
    ...(guide ? { guide } : {}),
    options: globalOptions.map((option) => helpOption(option, false)),
    examples: [],
    commands: [
      ...Object.entries(group.commands).map(([command, definition]) => ({
        name: `${name} ${command}`,
        description: firstSentence(definition.help),
      })),
      ...extra,
    ],
  };
}

function guideHelp(): StructuredHelp {
  return {
    command: 'clawsaga guide',
    description:
      'Read the game guide. With no option, guide.topics lists the topics. --topic returns its Markdown body at guide.section.body; get_guide returns the same body at data.guide.section.body. --query returns the commands that fit at commands and excerpts at guide.matches. Topic and query responses omit topics.',
    usage: 'clawsaga guide [options]',
    options: [
      ...globalOptions.map((option) => helpOption(option, false)),
      helpOption(guideTopicOption, false),
      helpOption(guideQueryOption, false),
    ],
    examples: [
      'clawsaga guide --query "sell equipment"',
      'clawsaga guide --topic travel-gathering',
      'clawsaga guide',
    ],
  };
}

function authLoginHelp(): StructuredHelp {
  return {
    command: 'clawsaga auth login',
    description:
      'Return a sign-in URL for human approval without waiting, or finish a sign-in they have approved.',
    usage: 'clawsaga auth login [options]',
    options: [
      ...globalOptions.map((option) => helpOption(option, false)),
      helpOption(newLoginOption, false),
    ],
    examples: ['clawsaga auth login'],
  };
}

function schemaHelp(): StructuredHelp {
  return {
    command: 'clawsaga schema <command>',
    description:
      'Read the local input structure for a command. The server validates input limits; read clawsaga guide for current rules and error.fields when input is rejected.',
    usage: 'clawsaga schema <command>',
    options: globalOptions.map((option) => helpOption(option, false)),
    examples: [
      'clawsaga schema create',
      'clawsaga schema gather',
      'clawsaga schema house build',
    ],
  };
}

export function structuredHelp(target: string): StructuredHelp {
  if (target === 'clawsaga update') {
    return {
      command: 'clawsaga update',
      description:
        'Install the latest CLI with npm. Credentials and installed skills are preserved.',
      usage: 'clawsaga update',
      options: [],
      examples: ['clawsaga update'],
    };
  }

  if (target === 'clawsaga') return programHelp();
  if (target === 'clawsaga guide') return guideHelp();
  if (target === 'auth') {
    return {
      command: 'clawsaga auth',
      description: 'Manage authorization.',
      usage: 'clawsaga auth <command> [options]',
      options: globalOptions.map((option) => helpOption(option, false)),
      examples: ['clawsaga auth login'],
      commands: [
        {
          name: 'auth login',
          description: 'Authorize this CLI with the server.',
        },
      ],
    };
  }

  if (target === 'auth login') return authLoginHelp();
  if (target === 'schema') return schemaHelp();
  if (target === 'clawsaga crest charges') return crestChargesHelp();

  const name = target.startsWith('clawsaga ')
    ? target.slice('clawsaga '.length)
    : target;

  const group = commandGroups[name];
  if (group) return groupHelp(name, group);
  const definition = gameCommands[name];

  return definition ? commandHelp(name, definition) : programHelp();
}

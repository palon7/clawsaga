import { Command, CommanderError, Option } from 'commander';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type AgentGameResponse,
  type AgentResumeResponse,
  type ChangelogResponse,
  type GuideResponse,
} from './protocol.js';
import { localeSchema } from './protocol/ids.js';
import { announcedChangelog, GameClient, serverOrigin } from './client.js';
import { unreadChangelogNotes } from './changelog-reads.js';
import { documentCommands } from './document-commands.js';
import { CliError, invalidArguments } from './errors.js';
import { recoveryHint, withRenderedHints } from './hints.js';
import { museUpdateNote, runsOnMuse } from './muse.js';
import { helloNotes, withNotes } from './notices.js';
import { configureAutoUpdate, updateCli } from './update.js';
import metadata from '../package.json' with { type: 'json' };
import {
  notSent,
  repeatActivity,
  sleepUnlessRefused,
  waitForActivityOrRoute,
} from './activity-wait.js';
import {
  bodySchema,
  jsonFlag,
  type CommandDefinition,
} from './command-definition.js';
import {
  commandInput,
  optionsSchema,
  repeatCount,
  type Values,
} from './command-input.js';
import { commandGroups, commands, gameCommands } from './command-registry.js';
import { searchCommands } from './command-search.js';
import {
  crestChargesCommand,
  runCrestCharges,
  runCrestPreview,
} from './crest-commands.js';
import {
  assertKnownSubcommand,
  newLoginOption,
  UnknownSubcommand,
  withoutHelpFlags,
  structuredHelp,
  trackHelp,
} from './help.js';

type Notify = (value: unknown) => void;
type InputObserver = (command: string, input: Record<string, unknown>) => void;

type CommandResult =
  | { ok: true; version: string }
  | { ok: true; data: Record<string, unknown> }
  | AgentGameResponse
  | GuideResponse
  | AgentResumeResponse
  | ChangelogResponse
  | Awaited<ReturnType<GameClient['login']>>;

type ExecutedCommand = {
  name: string;
  definition: CommandDefinition;
  character: string | undefined;
  wait: boolean;
  /** The command waits for an activity to end before it returns. */
  awaitsActivity: boolean;
};

/** What one `execute` call learns while commander parses and runs the command. */
type Run = {
  onInput: InputObserver;
  helpTarget: string;
  helpCommand: string;
  executed?: ExecutedCommand;
  schemaHelpResult?: {
    input_schema: Record<string, unknown>;
    input_kind: string;
  };
  result?: CommandResult;
};

function clientFor(values: Values) {
  return new GameClient(
    serverOrigin(values.server, {
      allowInsecureHttp: values.allowInsecureHttp === true,
    }),
  );
}

export async function execute(
  args: string[],
  notify: Notify,
  onInput: InputObserver = () => undefined,
) {
  const run: Run = {
    onInput,
    helpTarget: 'clawsaga',
    helpCommand: 'clawsaga --help',
  };

  const program = createProgram(run, notify);
  try {
    await program.parseAsync(args, { from: 'user' });
  } catch (error) {
    // Parsed again without the help flag, commander rejects the unknown name
    // and suggests a similar one.
    if (error instanceof UnknownSubcommand) {
      return execute(withoutHelpFlags(args), notify, onInput);
    }

    return helpOrFailure(error, run);
  }

  const output = commandOutput(run);
  if (!isGameResponse(output)) return output;

  return withNotes(output, await unreadChangelogNotes(announcedChangelog()));
}

/** Returns the structured version or help result, and throws every failure. */
function helpOrFailure(error: unknown, run: Run) {
  if (error instanceof CliError) throw withRecoveryGuidance(error, run);
  if (!(error instanceof CommanderError)) throw error;
  if (error.code === 'commander.version') {
    return { ok: true, version: metadata.version };
  }

  // commander also raises `commander.help` when a command that only has
  // subcommands is run without one.
  if (
    error.code === 'commander.helpDisplayed' ||
    error.code === 'commander.help'
  ) {
    return { ok: true, help: structuredHelp(run.helpTarget) };
  }

  const commands =
    error.code === 'commander.unknownCommand' &&
    run.helpCommand !== 'clawsaga auth --help'
      ? commandsLike(error.message, run.helpCommand)
      : [];

  throw new CliError('INVALID_ARGUMENTS', {
    message: error.message,
    help_command: run.helpCommand,
    ...(commands.length > 0 ? { commands } : {}),
  });
}

/**
 * The commands that fit the words of a name that does not exist, such as
 * `market-sell` for `sell-item`. `helpCommand` names the group it was looked
 * up in.
 */
function commandsLike(message: string, helpCommand: string) {
  // The fuzzy search takes memory in proportion to the length of a word.
  const name =
    /unknown command '([^']+)'/.exec(message)?.[1]?.slice(0, 100) ?? '';

  const group = helpCommand.replace(/^clawsaga | --help$/g, '');

  return searchCommands(group === '--help' ? name : `${group} ${name}`, 3);
}

function commandOutput(run: Run) {
  if (run.schemaHelpResult) return { ok: true, ...run.schemaHelpResult };
  const { result, executed } = run;
  if (!result) throw new CliError('INVALID_COMMAND');
  if (!isGameResponse(result)) return result;

  const rendered = withRenderedHints(result, executed?.character, {
    wait: executed?.wait ?? true,
  });

  if (executed?.name === 'hello' && rendered.ok) {
    return withNotes(rendered, helloNotes(rendered));
  }

  return withNotes(rendered, museUpdateNotes(executed, rendered));
}

// On Muse a finished activity wakes the agent, and its installed skill may
// tell it to stay quiet then, so the reminder rides on the result it reads.
function museUpdateNotes(
  executed: ExecutedCommand | undefined,
  response: AgentGameResponse,
) {
  const waitedForActivity =
    executed?.awaitsActivity === true && Boolean(response.data.last_result);

  return waitedForActivity && runsOnMuse() ? [museUpdateNote] : [];
}

function isGameResponse(result: object): result is AgentGameResponse {
  return 'schema_version' in result;
}

function withRecoveryGuidance(error: CliError, run: Run) {
  const definition = run.executed?.definition;
  const help = ['INVALID_ARGUMENTS', 'INVALID_INPUT_FILE'].includes(error.code)
    ? { help_command: run.helpCommand }
    : {};

  // 主活動・使用・廃棄の応答が読めない場合も、サーバーは受付済みかもしれない。
  // 送信前の失敗は除き、受付応答を失った場合と同じ復旧手順を返す。
  const activity = definition?.startsActivity === true;
  const itemChange = definition?.changesItems === true;
  const detail =
    (activity || itemChange) && isLostResponse(error)
      ? { ...error.detail, outcome: 'unknown' }
      : error.detail;

  // A thrown error never reaches withRenderedHints, so carry the recovery
  // guidance in the failure envelope itself.
  const hint = recoveryHint(detail, {
    character: run.executed?.character,
    activity,
    craft: definition?.repeat?.requestIdPerLot === true,
    itemChange,
  });

  if (Object.keys(help).length === 0 && !hint) return error;

  return new CliError(error.code, {
    ...detail,
    ...help,
    ...(hint ? { hint } : {}),
  });
}

function isLostResponse(error: CliError) {
  return (
    !notSent(error) &&
    (error.code === 'INVALID_RESPONSE' ||
      error.code === 'UPDATE_REQUIRED' ||
      error.code === 'SERVICE_UNAVAILABLE')
  );
}

function createProgram(run: Run, notify: Notify) {
  const program = new Command('clawsaga')
    .description('Play ClawSaga. Requires Node.js 22.12.0 or later.')
    .version(metadata.version)
    .addOption(
      new Option('-s, --server <origin>', 'ClawSaga origin')
        .env('CLAWSAGA_SERVER')
        .default(metadata.homepage),
    )
    .addOption(
      new Option(
        '-l, --content-language <language>',
        'Game content language for this call',
      ).choices(localeSchema.options),
    )
    .addOption(new Option('-c, --character <id>', 'Character ID'))
    // Left out of the agents' help: only a person running their own server sets it.
    .addOption(
      new Option('--allow-insecure-http', 'Allow plain HTTP to any host')
        .env('CLAWSAGA_ALLOW_INSECURE_HTTP')
        .hideHelp(),
    )
    .addOption(
      new Option(
        '--no-auto-update',
        'Disable automatic CLI updates',
      ).hideHelp(),
    )
    .hook('preAction', () => {
      configureAutoUpdate(program.opts().autoUpdate !== false);
    })
    .exitOverride()
    .configureHelp({
      showGlobalOptions: true,
      optionTerm: (option) =>
        `${option.flags}${option.mandatory ? ' (required)' : ''}`,
    })
    .configureOutput({
      writeOut: () => undefined,
      writeErr: () => undefined,
      outputError: () => undefined,
    });

  program.on('--help', () => {
    assertKnownSubcommand(program);
    run.helpTarget = 'clawsaga';
  });

  program
    .command('update')
    .description('Install the latest CLI with npm')
    .on('--help', () => {
      run.helpTarget = 'clawsaga update';
    })
    .action(async () => {
      run.result = { ok: true, version: await updateCli() };
    });

  addSchemaCommand(program, run);
  addDocumentCommands(program, run);
  for (const [name, definition] of Object.entries(commands)) {
    addGameCommand(program, run, notify, name, definition);
  }

  for (const [name, group] of Object.entries(commandGroups)) {
    const groupCommand = program.command(name).description(group.help);
    trackHelp(groupCommand, run, `clawsaga ${name}`, `clawsaga ${name} --help`);
    for (const [command, definition] of Object.entries(group.commands)) {
      addGameCommand(
        groupCommand,
        run,
        notify,
        `${name} ${command}`,
        definition,
      );
    }

    if (name === 'crest') addCrestChargesCommand(groupCommand, run);
  }

  return program;
}

function addCrestChargesCommand(groupCommand: Command, run: Run) {
  const command = crestChargesCommand(groupCommand);
  const target = 'clawsaga crest charges';
  trackHelp(command, run, target, `${target} --help`);
  command.action(async () => {
    const values = optionsSchema.parse(command.optsWithGlobals());
    run.result = await runCrestCharges(clientFor(values), values);
  });
}

function addSchemaCommand(program: Command, run: Run) {
  const schemaCommand = program
    .command('schema')
    .description(
      'Read the local input structure for a command. The server validates input limits; read clawsaga guide for current rules and error.fields when input is rejected.',
    )
    .argument(
      '<command...>',
      'Game command name, such as gather or house build',
    )
    .action((words: string[]) => {
      const definition = gameCommands[words.join(' ')];
      if (!definition) {
        throw invalidArguments(
          ['command'],
          'Choose a game command from clawsaga --help, then run clawsaga schema <command>.',
        );
      }

      const hasBody = definition.flags.some(([flags]) => flags === jsonFlag[0]);
      run.schemaHelpResult = {
        input_kind: hasBody ? 'json_body' : 'api_request',
        input_schema: z.toJSONSchema(
          hasBody ? bodySchema(definition) : definition.schema,
          { io: 'input' },
        ),
      };
    });

  trackHelp(schemaCommand, run, 'schema', 'clawsaga schema --help');
}

function addDocumentCommands(program: Command, run: Run) {
  for (const document of documentCommands) {
    const command = program
      .command(document.name)
      .description(document.description);

    for (const option of document.options) {
      command.option(option.flags, option.description);
    }

    const target = `clawsaga ${document.name}`;
    trackHelp(command, run, target, `${target} --help`);
    command.action(async () => {
      const values = optionsSchema.parse(command.optsWithGlobals());
      const client = clientFor(values);
      const response = await client.readDocument(
        document.path(values),
        document.schema,
      );

      await document.onRead?.(client.origin, response);
      run.result = document.extend?.(response, values) ?? response;
    });
  }

  const auth = program.command('auth').description('Manage authorization');
  trackHelp(auth, run, 'auth', 'clawsaga auth --help');
  const login = auth
    .command('login')
    .description('Return a device verification URL without waiting')
    .option(newLoginOption.flags, newLoginOption.description);

  trackHelp(login, run, 'auth login', 'clawsaga auth login --help');
  login.action(async () => {
    const values = optionsSchema.parse(login.optsWithGlobals());
    run.result = await clientFor(values).login({
      replacePending: values.new ?? false,
    });
  });
}

/** `name` is the full name from `gameCommands`; `parent` runs its last word. */
function addGameCommand(
  parent: Command,
  run: Run,
  notify: Notify,
  name: string,
  definition: CommandDefinition,
) {
  const command = parent
    .command(name.slice(name.lastIndexOf(' ') + 1))
    .description(definition.help);

  for (const [flags, description] of definition.flags) {
    command.option(flags, description);
  }

  if (definition.inputExample) {
    command.addHelpText(
      'after',
      `\nJSON body: use input_example below with your own content. Full schema: clawsaga schema ${name}.`,
    );
  }

  trackHelp(command, run, `clawsaga ${name}`, `clawsaga ${name} --help`);
  command.action(async () => {
    const executed: ExecutedCommand = {
      name,
      definition,
      character: undefined,
      wait: true,
      awaitsActivity: false,
    };

    run.executed = executed;

    const values = optionsSchema.parse(command.optsWithGlobals());
    Object.assign(executed, parsedRun(definition, values));

    if (name === 'crest preview') {
      run.result = await runCrestPreview(
        clientFor(values),
        definition,
        values,
        run.onInput,
      );

      return;
    }

    validateOptions(definition, values, command.opts());

    const requestedId = values.request;
    if (definition.autoRequestId && requestedId === undefined) {
      values.request = randomUUID();
    }

    const input = await commandInput(definition, values);
    run.onInput(name, input);
    const client = clientFor(values);

    if (definition.sleepsUntil) {
      const refusal = await sleepUnlessRefused(
        client,
        definition.path,
        input,
        values.until,
      );

      if (refusal) {
        run.result = refusal;

        return;
      }
    }

    if (definition.repeat) {
      const { requestIdPerLot } = definition.repeat;
      const count = repeatCount(requestIdPerLot, values, requestedId);
      run.result = executed.wait
        ? await repeatActivity(
            client,
            definition.path,
            input,
            activityValues(values),
            count,
            { requestIdPerLot, notify },
          )
        : await invokeGame(client, definition, input, values);

      return;
    }

    if (definition.send) {
      run.result = await definition.send({
        client,
        path: definition.path,
        input,
        values,
        notify,
      });

      return;
    }

    const response = await invokeGame(client, definition, input, values);
    run.result =
      definition.startsActivity && response.ok && executed.wait
        ? await waitForActivityOrRoute(
            client,
            activityValues(values),
            response,
            notify,
          )
        : response;
  });
}

/** What the parsed options say about how the command runs. */
function parsedRun(
  definition: CommandDefinition,
  values: Values,
): Pick<ExecutedCommand, 'character' | 'wait' | 'awaitsActivity'> {
  const wait = values.wait !== false;
  // A read waits only when --wait is given; an activity start unless --no-wait.
  // `use` starts an activity for some items only, and its `send` waits for it.
  const mayStartActivity =
    definition.startsActivity === true ||
    definition.waitsOn === 'character/activity';

  const awaitsActivity = mayStartActivity
    ? wait
    : definition.waitsForActivity === true && values.wait === true;

  return { character: values.character, wait, awaitsActivity };
}

function activityValues(values: Values) {
  return { character: values.character, locale: values.contentLanguage };
}

function validateOptions(
  definition: CommandDefinition,
  values: Values,
  provided: Record<string, unknown>,
) {
  if (definition.requiresCharacter !== false && !values.character) {
    throw invalidArguments(
      ['character'],
      "Required option '-c, --character <id>' was not provided.",
    );
  }

  if (values.request?.trim() === '') {
    throw invalidArguments(
      ['request'],
      '--request requires a non-empty request ID.',
    );
  }

  for (const [flags, , required] of definition.flags) {
    const key = new Option(flags).attributeName();
    if (!required || provided[key] !== undefined) continue;
    throw invalidArguments(
      [key],
      `Required option '${flags}' was not provided.`,
    );
  }
}

async function invokeGame(
  client: GameClient,
  definition: CommandDefinition,
  input: Record<string, unknown>,
  values: Values,
) {
  try {
    return await client.invoke(definition.path, input);
  } catch (error) {
    // A failed request reports the request_id it sent, so an exact retry can
    // reuse it even when the CLI generated it.
    if (definition.autoRequestId && error instanceof CliError) {
      throw new CliError(error.code, {
        ...error.detail,
        request_id: input.request_id,
        ...definition.errorContext?.(values, input),
      });
    }

    throw error;
  }
}

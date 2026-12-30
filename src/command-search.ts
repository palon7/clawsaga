import MiniSearch from 'minisearch';
import { commandGroups, gameCommands } from './command-registry.js';
import { firstSentence, structuredHelp } from './help.js';
import { commandByOperation } from './response-data-keys.generated.js';
import { searchSynonyms } from './search-synonyms.generated.js';

export type CommandMatch = { name: string; description: string };

const separator = /[\s\p{P}|]+/u;

// Words of a whole question that say nothing about the feature.
const ignoredWords = new Set(
  'a an and are at be by can do does for from get go how i if in into is it me my of on or that the this to up what when where with you'.split(
    ' ',
  ),
);

function words(text: string): string[] {
  return text.split(separator).filter((word) => word.length > 0);
}

// Applied to the index and the query, so `selling` finds `sell`.
function searchTerm(word: string): string | null {
  const term = word.toLowerCase();
  if (ignoredWords.has(term)) return null;

  return term.length > 4 ? term.replace(/(ing|ed|(?<!s)s)$/, '') : term;
}

// A map, because the words of a query can be names that every object inherits,
// such as `constructor`.
const synonyms = new Map(Object.entries(searchSynonyms));

function withSynonyms(query: string): string {
  const searched = words(query.toLowerCase());

  return searched
    .flatMap(
      (word, index) =>
        // `give up` is not about giving.
        synonyms.get(`${word} ${searched[index + 1]}`) ?? [
          word,
          ...(synonyms.get(word) ?? []),
        ],
    )
    .join(' ');
}

// The guide also names a command by its server operation, such as
// `start_combat` for `fight`.
function operationsOf(command: string): string {
  return Object.keys(commandByOperation)
    .filter((operation) => commandByOperation[operation] === command)
    .join(' ');
}

// The commands of the help lists that are not in `gameCommands`, such as
// `changelog` and `crest charges`.
function otherCommands(): { name: string; help: string }[] {
  const helpTargets = ['clawsaga', ...Object.keys(commandGroups)];

  return helpTargets
    .flatMap((target) => structuredHelp(target).commands ?? [])
    .map(({ name, description }) => ({
      name: name.replace(/ [[<].*$/, ''),
      help: description,
    }))
    .filter(({ name }) => !gameCommands[name] && !commandGroups[name]);
}

type SearchedCommand = { name: string; help: string; flags: string };

function searchedCommands(): SearchedCommand[] {
  return [
    ...Object.entries(gameCommands).map(([name, { help, flags }]) => ({
      name,
      help,
      flags: flags
        .map(([flag, description]) => `${flag} ${description}`)
        .join(' '),
    })),
    ...otherCommands().map((command) => ({ ...command, flags: '' })),
  ];
}

// The command whose name or operation the query spells out, as `house-status`
// and `get_house` do. The ranking cannot tell it from the others on the same
// subject, because it ignores words such as `get` and `my`.
function namedCommand(
  commands: SearchedCommand[],
  query: string,
): string | undefined {
  const spelled = (name: string) => words(name.toLowerCase()).join(' ');
  const name = spelled(query);

  return commands.find(
    (command) =>
      spelled(command.name) === name ||
      spelled(operationsOf(command.name)) === name,
  )?.name;
}

function commandIndex(commands: SearchedCommand[]) {
  const index = new MiniSearch({
    idField: 'name',
    fields: ['name', 'operation', 'summary', 'help', 'flags'],
    storeFields: ['summary'],
    tokenize: words,
    processTerm: searchTerm,
    searchOptions: {
      // The name and the first sentence say what a command does; the rest is
      // conditions that mention many other features.
      boost: { name: 3, operation: 2, summary: 2, flags: 0.5 },
      // Short words would match unrelated ones.
      prefix: (term) => term.length >= 4,
      fuzzy: (term) => (term.length >= 5 ? 0.2 : false),
    },
  });

  index.addAll(
    commands.map((command) => ({
      ...command,
      operation: operationsOf(command.name),
      summary: firstSentence(command.help),
    })),
  );

  return index;
}

/** The commands that best fit a few English words, best first. */
export function searchCommands(query: string, limit = 5): CommandMatch[] {
  const commands = searchedCommands();
  const named = namedCommand(commands, query);

  return commandIndex(commands)
    .search(withSynonyms(query))
    .toSorted(
      (left, right) => Number(right.id === named) - Number(left.id === named),
    )
    .slice(0, limit)
    .map(({ id, summary }) => ({
      name: String(id),
      description: String(summary),
    }));
}

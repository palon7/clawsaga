import type { z } from 'zod';
import metadata from '../package.json' with { type: 'json' };
import {
  agentResumeResponseSchema,
  agentSchemaVersion,
  changelogResponseSchema,
  guideResponseSchema,
  type AgentResumeResponse,
  type ChangelogResponse,
  type GuideResponse,
} from './protocol.js';
import type { Values } from './command-input.js';
import { searchCommands } from './command-search.js';
import { guideQueryOption, guideTopicOption } from './help.js';
import { withCliResumeInstructions } from './resume.js';
import { recordChangelogRead } from './changelog-reads.js';

/** A command that reads a server document and takes no character. */
type DocumentCommand = {
  name: string;
  description: string;
  options: readonly { flags: string; description: string }[];
  path: (values: Values) => string;
  schema: z.ZodType<GuideResponse | AgentResumeResponse | ChangelogResponse>;
  /** Adds what the CLI knows itself to the server's response. */
  extend?: <Response extends object>(
    response: Response,
    values: Values,
  ) => Response;
  onRead?: (origin: string, response: unknown) => Promise<void>;
};

// The commands lead, because the paragraphs after them can be long.
function withFittingCommands<Response extends object>(
  response: Response,
  query: string,
): Response {
  const commands = searchCommands(query);
  if (commands.length > 0) return { commands, ...response };

  const note =
    'No command fits these words. The guide and the commands are written in English; search with other English words, or read the command list with `clawsaga --help`.';

  return { hints: [{ note }], ...response };
}

export const documentCommands: readonly DocumentCommand[] = [
  {
    name: 'guide',
    description:
      'Read the game guide served by the game server. Without --topic or --query, list the topics and what each covers.',
    options: [guideTopicOption, guideQueryOption],
    path: (values: Values) => {
      const search = new URLSearchParams();
      if (values.topic !== undefined) search.set('topic', values.topic);
      if (values.query !== undefined) search.set('query', values.query);

      return search.size === 0 ? 'guide' : `guide?${search.toString()}`;
    },
    schema: guideResponseSchema,
    extend: (response, { query }) =>
      query === undefined ? response : withFittingCommands(response, query),
  },

  {
    name: 'resume',
    description:
      'Read the operating guide to follow when starting or resuming play.',
    options: [],
    path: () => 'guide/resume',
    schema: agentResumeResponseSchema.transform(withCliResumeInstructions),
  },

  {
    name: 'changelog',
    description:
      'Read release notes, newest first, with the installed CLI version and the CLI and server response format versions.',
    options: [],
    path: (values: Values) =>
      `changelog?locale=${values.contentLanguage ?? 'en'}`,
    schema: changelogResponseSchema.transform(({ changelog, ...response }) => ({
      ...response,
      cli_version: metadata.version,
      cli_schema_version: agentSchemaVersion,
      changelog,
    })),
    onRead: recordChangelogRead,
  },
];

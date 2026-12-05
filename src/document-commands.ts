import type { z } from 'zod';
import {
  agentResumeResponseSchema,
  changelogResponseSchema,
  guideResponseSchema,
  type AgentResumeResponse,
  type ChangelogResponse,
  type GuideResponse,
} from './protocol.js';
import type { Values } from './command-input.js';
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
  onRead?: (origin: string, response: unknown) => Promise<void>;
};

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
    description: 'Read the server changelog, newest first.',
    options: [],
    path: (values: Values) =>
      `changelog?locale=${values.contentLanguage ?? 'en'}`,
    schema: changelogResponseSchema,
    onRead: recordChangelogRead,
  },
];

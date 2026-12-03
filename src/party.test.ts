import { afterEach, expect, it, vi } from 'vitest';
import { agentSchemaVersion, type AgentGameResponse } from './protocol.js';
import { GameClient } from './client.js';
import { execute } from './commands.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const character = 'm7Qp2_aR9L-x';
const noel = 'Noel00000000';

function response(data: Record<string, unknown>): AgentGameResponse {
  return {
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: '2026-12-02T00:00:00.000Z',
    data,
  };
}

function party(...members: [string, string][]) {
  return response({
    party: {
      number: 4,
      code: 'K7QD2MXP',
      expires_at: '2026-12-03T00:00:00Z',
      members: members.map(([character_id, display_name], index) => ({
        character_id,
        display_name,
        job: 'warrior',
        level: 20,
        location: { id: 'crossroads', name: 'Crossroads', kind: 'town' },
        ...(index === 0 ? { leader: true } : {}),
      })),
    },
  });
}

function stubResponses(...responses: AgentGameResponse[]) {
  const invoke = vi.spyOn(GameClient.prototype, 'invoke');
  for (const next of responses) invoke.mockResolvedValueOnce(next);

  return invoke;
}

it.each<[string[], string, Record<string, unknown>]>([
  [
    ['join', '--code', 'K7QD2MXP'],
    'character/party/join',
    { code: 'K7QD2MXP' },
  ],
  [
    ['leave', '--remove', noel],
    'character/party/leave',
    { remove_character_id: noel },
  ],
])('party %j sends one request', async (args, path, body) => {
  const invoke = stubResponses(party([character, 'Aria']));

  await execute(['party', ...args, '-c', character], vi.fn());

  expect(invoke.mock.calls).toEqual([
    [path, { character_id: character, ...body }],
  ]);
});

import { spawn, type ChildProcess } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { agentSchemaVersion } from './protocol.js';
import { readCliEvents } from './test-event-log.js';

// 実際の配布CLIを子プロセスで動かし、ローカルHTTPハーネスだけで受付・待機の
// 中断と、別プロセスからの同じ活動の回収を確かめる。参照するbundleは
// `pnpm build`の生成物で、`pnpm check`はtestより先にbuildする。
const cli = fileURLToPath(new URL('../bin/clawsaga.mjs', import.meta.url));
const characterId = 'Traveler0000';
const travelId = 1;
const serverTime = '2026-09-19T00:00:00.000Z';
const contractFixtures = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../test-fixtures/agent-responses.json', import.meta.url),
    ),
    'utf8',
  ),
) as { name: string; response: { ok: boolean; schema_version: string } }[];

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const runningTravel = {
  kind: 'travel',
  activity_id: travelId,
  from: { id: 'dolgan', name: 'Dolgan', kind: 'town' },
  to: { id: 'openpit', name: 'Open pit', kind: 'field' },
  started_at: serverTime,
  arrives_at: '2026-09-19T00:00:15.000Z',
  duration_seconds: 15,
  status: 'RUNNING',
};

function accepted(pollSeconds: number) {
  return JSON.stringify({
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: serverTime,
    next_poll_after_seconds: pollSeconds,
    data: { activity: runningTravel },
  });
}

const currentActivity = JSON.stringify({
  ok: true,
  schema_version: agentSchemaVersion,
  server_time: serverTime,
  data: { activity: runningTravel },
});

type Recorded = { path: string; body: Record<string, unknown> };

function harness(
  handle: (
    request: Recorded,
    response: ServerResponse,
    requests: Recorded[],
  ) => void,
) {
  const requests: Recorded[] = [];
  const server: Server = createServer((incoming, response) => {
    let raw = '';
    incoming.setEncoding('utf8');
    incoming.on('data', (chunk) => (raw += chunk));
    incoming.on('end', () => {
      const path = new URL(incoming.url ?? '/', 'http://localhost').pathname;
      const request = {
        path,
        body: (raw ? JSON.parse(raw) : {}) as Record<string, unknown>,
      };

      requests.push(request);
      handle(request, response, requests);
    });
  });

  return new Promise<{ origin: string; requests: Recorded[] }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      cleanups.push(
        () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      );
      resolve({ origin: `http://127.0.0.1:${port}`, requests });
    });
  });
}

function workspace(origin: string) {
  const directory = mkdtempSync(join(tmpdir(), 'clawsaga-cli-'));
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, '.clawsaga'));
  writeFileSync(
    join(directory, '.clawsaga', 'credentials.json'),
    JSON.stringify({
      [origin]: {
        access_token: 'test-token',
        refresh_token: 'test-refresh',
        expires_at: Date.now() + 3_600_000,
        scope: 'game:read game:play offline_access',
      },
    }),
  );

  return directory;
}

function runCli(
  origin: string,
  args: string[],
  extraEnv: NodeJS.ProcessEnv = {},
) {
  const directory = workspace(origin);
  // The CLI reads and writes credentials under the home directory.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: directory,
    USERPROFILE: directory,
    CLAWSAGA_EVENT_LOG: undefined,
    ...extraEnv,
  };

  delete env.CLAWSAGA_SERVER;

  const child: ChildProcess = spawn(
    process.execPath,
    [cli, ...args, '-s', origin],
    { cwd: directory, env },
  );

  let stdout = '';
  let stderr = '';
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => (stdout += chunk));
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => (stderr += chunk));

  cleanups.push(() => {
    child.kill('SIGKILL');
  });

  return {
    child,
    stdout: () => stdout,
    stderr: () => stderr,
    // 'close' fires after the stdio pipes drain; 'exit' does not.
    exited: new Promise<{ code: number | null; signal: string | null }>(
      (resolve) =>
        child.on('close', (code, signal) => resolve({ code, signal })),
    ),
  };
}

async function waitFor(check: () => boolean, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for output');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

it('prints the reply cursor from board --unread-only without opening a thread', async () => {
  const boardThreads = {
    threads: [
      { thread_number: 12, unread: true, latest_unread_reply_number: 47 },
    ],
    next_cursor: null,
  };

  const { origin, requests } = await harness((_request, response) => {
    response.end(
      JSON.stringify({
        ok: true,
        schema_version: agentSchemaVersion,
        server_time: serverTime,
        data: { board_threads: boardThreads },
      }),
    );
  });

  const listed = runCli(origin, ['board', '-c', characterId, '--unread-only']);
  expect(await listed.exited).toEqual({ code: 0, signal: null });
  expect(JSON.parse(listed.stdout())).toMatchObject({
    data: { board_threads: boardThreads },
  });
  expect(requests).toEqual([
    {
      path: '/api/v1/character/board',
      body: { character_id: characterId, unread_only: true },
    },
  ]);
});

it('recovers an accepted travel whose response was lost, without a second start', async () => {
  const { origin, requests } = await harness((request, response) => {
    if (request.path === '/api/v1/character/travel') {
      // サーバーは受付済みだが応答が届かない。
      response.destroy();

      return;
    }

    response.end(currentActivity);
  });

  const first = runCli(origin, [
    'travel',
    '-c',
    characterId,
    '--to',
    'openpit',
  ]);

  const failed = await first.exited;
  expect(failed.code).not.toBe(0);
  expect(JSON.parse(first.stdout())).toMatchObject({
    ok: false,
    error: { hint: expect.stringContaining(`activity -c ${characterId}`) },
  });

  const recovery = runCli(origin, ['activity', '-c', characterId]);
  expect(await recovery.exited).toEqual({ code: 0, signal: null });
  expect(JSON.parse(recovery.stdout())).toMatchObject({
    ok: true,
    data: { activity: { activity_id: travelId, status: 'RUNNING' } },
  });

  // 受付応答を失っても、開始要求は1回だけ。
  expect(
    requests.filter((entry) => entry.path === '/api/v1/character/travel'),
  ).toHaveLength(1);
  // 活動IDが不明なときは -a を付けずに現在の活動を照会する。
  expect(
    requests.filter((entry) => entry.path === '/api/v1/character/activity'),
  ).toEqual([
    { path: '/api/v1/character/activity', body: { character_id: characterId } },
  ]);
}, 20_000);

it('recovers a travel killed during the wait from its acceptance diagnostic', async () => {
  const { origin, requests } = await harness((request, response) => {
    if (request.path === '/api/v1/character/travel') {
      response.end(accepted(30));

      return;
    }

    response.end(currentActivity);
  });

  const waiting = runCli(origin, [
    'travel',
    '-c',
    characterId,
    '--to',
    'openpit',
  ]);

  await waitFor(() => waiting.stderr().includes('activity_accepted'));
  waiting.child.kill('SIGKILL');
  await waiting.exited;

  expect(waiting.stdout()).toBe('');

  const line = waiting
    .stderr()
    .split('\n')
    .find((entry) => entry.includes('activity_accepted'));

  const diagnostic = JSON.parse(line ?? '{}') as Record<string, unknown>;

  expect(diagnostic).toMatchObject({
    event: 'activity_accepted',
    activity_id: travelId,
    kind: 'travel',
    started_at: serverTime,
    arrives_at: '2026-09-19T00:00:15.000Z',
    next_poll_after_seconds: 30,
  });

  const recovery = runCli(origin, [
    'activity',
    '-c',
    characterId,
    '-a',
    String(diagnostic.activity_id),
  ]);

  expect(await recovery.exited).toEqual({ code: 0, signal: null });
  expect(JSON.parse(recovery.stdout())).toMatchObject({
    ok: true,
    data: { activity: { activity_id: travelId, status: 'RUNNING' } },
  });

  expect(
    requests.filter((entry) => entry.path === '/api/v1/character/travel'),
  ).toHaveLength(1);
  // 回収した照会は診断どおりの活動IDを送る。
  expect(
    requests.filter((entry) => entry.path === '/api/v1/character/activity'),
  ).toEqual([
    {
      path: '/api/v1/character/activity',
      body: { character_id: characterId, activity_id: travelId },
    },
  ]);
}, 20_000);

it('preserves a failure and an accepted activity through the built CLI', async () => {
  // 子プロセスの出力経路はfixtureによらず1本なので、失敗応答と、travel専用の
  // 分岐を通る受付応答だけを流す。
  const fixtures = contractFixtures.filter(
    ({ name }) => name === 'business_failure' || name === 'accepted_activity',
  );

  let index = 0;
  const { origin, requests } = await harness((_request, response) => {
    const fixture = fixtures[index++];
    if (!fixture) throw new Error('Unexpected CLI request');
    response.statusCode = fixture.response.ok ? 200 : 404;
    response.end(JSON.stringify(fixture.response));
  });

  for (const fixture of fixtures) {
    const args =
      fixture.name === 'accepted_activity'
        ? ['travel', '-c', characterId, '--to', 'openpit', '--no-wait']
        : ['activity', '-c', characterId];

    const cli = runCli(origin, args);
    expect(await cli.exited).toEqual({
      code: fixture.response.ok ? 0 : 1,
      signal: null,
    });
    const output: { hints?: unknown } & Record<string, unknown> = JSON.parse(
      cli.stdout(),
    );

    // 先頭だけ読まれても失敗とヒントが落ちないよう`data`より前に出し、時刻は
    // 最後に置く。
    const keys = Object.keys(output);
    expect(keys.slice(0, 2)).toEqual(
      fixture.response.ok ? ['ok', 'hints'] : ['ok', 'error'],
    );
    expect(keys.at(-1)).toBe('server_time');

    if (fixture.name === 'accepted_activity') {
      expect(output.hints).toEqual([
        {
          note: expect.stringContaining('activity -a 6 -c Traveler0000'),
        },
      ]);
      delete output.hints;
    }

    const expected: Record<string, unknown> = { ...fixture.response };
    delete expected.schema_version;
    expect(output).toEqual(expected);
  }

  expect(requests).toHaveLength(fixtures.length);
  expect(
    requests.filter((request) => request.path === '/api/v1/character/travel'),
  ).toHaveLength(1);
});

it.each(['file', 'stdin'])(
  'records JSON input read from %s without consuming it twice',
  async (source) => {
    const { origin, requests } = await harness((_request, response) =>
      response.end(currentActivity),
    );

    const dir = workspace(origin);
    const file = join(dir, 'events.jsonl');
    const body = { text: 'He said "hi" & $HOME\nnext line', language: 'en' };
    const input = join(dir, 'input.json');
    writeFileSync(input, JSON.stringify(body));
    const cli = runCli(
      origin,
      ['chat-send', '-c', characterId, '-i', source === 'stdin' ? '-' : input],
      { CLAWSAGA_EVENT_LOG: file },
    );

    cli.child.stdin?.end(source === 'stdin' ? JSON.stringify(body) : undefined);
    expect(await cli.exited).toEqual({ code: 0, signal: null });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toEqual({ ...body, character_id: characterId });
    const records = readCliEvents(file);
    expect(records.find((record) => record.type === 'input')).toMatchObject({
      command: 'chat-send',
      data: requests[0]?.body,
    });
    expect(records.find((record) => record.type === 'result')).toMatchObject({
      data: JSON.parse(cli.stdout()),
    });
    expect(records.at(-1)).toMatchObject({ type: 'finish', exit_code: 0 });
  },
);

it('logs input and acceptance while the CLI is still waiting, without inventing a result on kill', async () => {
  const { origin, requests } = await harness((_request, response) => {
    response.end(accepted(60));
  });

  const file = join(workspace(origin), 'events.jsonl');
  const cli = runCli(origin, ['travel', '-c', characterId, '--to', 'openpit'], {
    CLAWSAGA_EVENT_LOG: file,
  });

  await waitFor(() => cli.stderr().includes('activity_accepted'));

  const records = readCliEvents(file);
  expect(cli.child.exitCode).toBeNull();
  expect(records.find((record) => record.type === 'input')).toMatchObject({
    command: 'travel',
    data: requests[0]?.body,
  });
  expect(
    records.find((record) => record.type === 'notification'),
  ).toMatchObject({
    data: { event: 'activity_accepted', activity_id: travelId },
  });
  expect(
    records.some((record) => ['result', 'finish'].includes(record.type)),
  ).toBe(false);

  cli.child.kill('SIGKILL');
  expect(await cli.exited).toEqual({ code: null, signal: 'SIGKILL' });
  expect(readFileSync(file, 'utf8')).not.toContain('"type":"finish"');
});

it('records the actual failing exit when the output pipe closes before the result', async () => {
  let answer: ServerResponse | undefined;
  const { origin } = await harness((_request, response) => {
    answer = response;
  });

  const file = join(workspace(origin), 'events.jsonl');
  const cli = runCli(origin, ['activity', '-c', characterId], {
    CLAWSAGA_EVENT_LOG: file,
  });

  await waitFor(() => answer !== undefined);
  await new Promise<void>((resolve) => {
    cli.child.stdout?.once('close', resolve);
    cli.child.stdout?.destroy();
  });
  answer?.end(currentActivity);
  expect(await cli.exited).toEqual({ code: 1, signal: null });
  expect(readCliEvents(file).at(-1)).toMatchObject({
    type: 'finish',
    exit_code: 1,
  });
});

it('copies hints and attention to stderr as a JSON line', async () => {
  const hints = [{ note: 'Your bag is nearly full.' }];
  const attention = { unread_direct_messages: 1 };
  const { origin } = await harness((_request, response) => {
    response.end(
      JSON.stringify({ ...JSON.parse(currentActivity), hints, attention }),
    );
  });

  const cli = runCli(origin, ['activity', '-c', characterId]);
  expect(await cli.exited).toEqual({ code: 0, signal: null });

  // stdoutとstderrをまとめて読んでも、どの行もJSONとして解析できる。
  const lines = `${cli.stdout()}${cli.stderr()}`.trim().split('\n');
  const parsed = lines.map((line) => JSON.parse(line) as unknown);

  expect(JSON.parse(cli.stdout())).toMatchObject({ hints, attention });
  expect(parsed).toContainEqual({ hints, attention });
});

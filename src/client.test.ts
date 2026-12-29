import { chmod, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import lockfile from 'proper-lockfile';
import { afterEach, expect, it, vi } from 'vitest';
import {
  CredentialStore,
  credentialPath,
  isPendingAuthorization,
} from './credentials.js';
import { announcedCliUpdate, GameClient, serverOrigin } from './client.js';
import { CliError } from './errors.js';
import { agentSchemaVersion } from './protocol.js';
import { z } from 'zod';
import metadata from '../package.json' with { type: 'json' };

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();

  return { ...fs, chmod: vi.fn(fs.chmod) };
});

// Every credential write waits for fsync, and one test writes over a dozen times, so a busy
// CI disk can push it past the default 5 seconds.
vi.setConfig({ testTimeout: 30_000 });

const directories: string[] = [];
const origin = 'https://clawsaga.example';
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'clawsaga-cli-'));
  directories.push(directory);
  const path = join(directory, 'private', 'credentials.json');
  const store = new CredentialStore(path);
  await store.update((entries) => {
    entries[origin] = {
      access_token: 'old-access',
      refresh_token: 'old-refresh',
      scope: 'game:read game:play offline_access',
      expires_at: 0,
    };
  });

  return { store, path };
}

it('rejects unsafe servers', () => {
  for (const value of [
    'http://example.com',
    'https://user:secret@example.com',
    'https://example.com/path',
    'https://example.com/?token=secret',
  ]) {
    expect(() => serverOrigin(value)).toThrow('INVALID_SERVER');
  }

  expect(serverOrigin('http://localhost:3000')).toBe('http://localhost:3000');
  expect(
    serverOrigin('http://172.17.0.1:3201', { allowInsecureHttp: true }),
  ).toBe('http://172.17.0.1:3201');
});

it('keeps storage and locks inside the home directory and excludes them from Git', async () => {
  const home = await mkdtemp(join(tmpdir(), 'clawsaga-home-'));
  directories.push(home);
  const path = credentialPath(home);
  const store = new CredentialStore(path);
  await store.update((entries) => {
    entries[origin] = {
      access_token: 'access',
      refresh_token: 'refresh',
      expires_at: 0,
      scope: 'game:read',
    };
  });

  expect(await readFile(join(home, '.clawsaga', '.gitignore'), 'utf8')).toBe(
    '*\n',
  );
  expect(
    await new CredentialStore(path).update((entries) => {
      const entry = entries[origin];

      return entry && !isPendingAuthorization(entry)
        ? entry.access_token
        : undefined;
    }),
  ).toBe('access');

  const other = new CredentialStore(credentialPath(join(home, 'other')));
  const request = vi.fn<typeof fetch>();
  await expect(
    new GameClient(origin, other, request).accessToken(),
  ).rejects.toThrow('AUTH_REQUIRED');
  expect(request).not.toHaveBeenCalled();
});

it('keeps credentials private and serializes concurrent refreshes without stale writes', async () => {
  const { store, path } = await fixture();
  const other = new CredentialStore(path);
  const read = other.read.bind(other);
  const observed = new Promise<void>((resolve) => {
    vi.spyOn(other, 'read').mockImplementationOnce(async () => {
      const entries = await read();
      resolve();

      return entries;
    });
  });

  const request = vi.fn<typeof fetch>().mockImplementation(async () => {
    await observed;

    return Response.json({
      access_token: 'new-access',
      refresh_token: 'new-refresh',
      expires_in: 3600,
      scope: 'game:read game:play offline_access',
    });
  });

  const first = new GameClient(origin, store, request).accessToken();
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  const second = new GameClient(origin, other, request).accessToken();
  expect(await Promise.all([first, second])).toEqual([
    'new-access',
    'new-access',
  ]);
  expect(request).toHaveBeenCalledTimes(1);

  if (process.platform !== 'win32') {
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect((await stat(join(path, '..'))).mode & 0o777).toBe(0o700);
  }

  expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({
    [origin]: { refresh_token: 'new-refresh' },
  });
});

it('serves a valid token while another process holds the lock', async () => {
  const { store, path } = await fixture();
  await store.update((entries) => {
    const current = entries[origin];
    if (current) current.expires_at = Date.now() + 600_000;
  });
  const directory = join(path, '..');
  const release = await lockfile.lock(directory, {
    realpath: false,
    lockfilePath: join(directory, 'credentials.lock'),
  });

  const request = vi.fn<typeof fetch>();

  try {
    expect(
      await new GameClient(
        origin,
        new CredentialStore(path),
        request,
      ).accessToken(),
    ).toBe('old-access');
  } finally {
    await release();
  }

  expect(request).not.toHaveBeenCalled();
});

it('saves, updates and reads credentials even when permission changes fail', async () => {
  await vi.mocked(chmod).withImplementation(
    () =>
      Promise.reject(
        Object.assign(new Error('Permission changes unavailable'), {
          code: 'EPERM',
        }),
      ),
    async () => {
      const { store, path } = await fixture();
      await store.update((entries) => {
        const entry = entries[origin]!;
        if (!isPendingAuthorization(entry)) {
          entry.access_token = 'updated-access';
        }
      });

      expect(
        await store.update((entries) => {
          const entry = entries[origin];

          return entry && !isPendingAuthorization(entry)
            ? entry.access_token
            : undefined;
        }),
      ).toBe('updated-access');
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({
        [origin]: { access_token: 'updated-access' },
      });
    },
  );
});

it('does not replay a game mutation after a 401 or network failure', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });

  for (const response of [
    new Response(null, { status: 401 }),
    new Error('fixture network'),
  ]) {
    const request = vi.fn<typeof fetch>();
    if (response instanceof Error) request.mockRejectedValue(response);
    else request.mockResolvedValue(response);
    const client = new GameClient(origin, store, request);

    await expect(client.invoke('character/travel', {})).rejects.toThrow(
      response instanceof Error ? 'NETWORK_ERROR' : 'AUTH_REQUIRED',
    );
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it('keeps the system error code and hints at a Codex sandbox without network', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });
  const blocked = new TypeError('fetch failed', {
    cause: Object.assign(new Error('getaddrinfo'), { code: 'EAI_AGAIN' }),
  });

  const client = new GameClient(
    origin,
    store,
    vi.fn<typeof fetch>().mockRejectedValue(blocked),
  );

  vi.stubEnv('CODEX_SANDBOX_NETWORK_DISABLED', undefined);
  await expect(client.invoke('character/travel', {})).rejects.toMatchObject({
    detail: { cause: 'EAI_AGAIN', outcome: 'unknown' },
  });
  await expect(
    client.invoke('character/travel', {}),
  ).rejects.not.toHaveProperty('detail.message');

  vi.stubEnv('CODEX_SANDBOX_NETWORK_DISABLED', '1');
  await expect(client.invoke('character/travel', {})).rejects.toMatchObject({
    detail: { message: expect.stringContaining('outside the sandbox') },
  });
});

it('reports 5xx and unreadable responses without exposing response contents', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });
  const cases = [
    {
      response: new Response('private upstream details', { status: 502 }),
      code: 'SERVICE_UNAVAILABLE',
    },
    {
      response: Response.json({
        ok: true,
        schema_version: agentSchemaVersion,
        server_time: '2026-09-11T00:00:00.000Z',
        next_poll_after_seconds: 'private upstream details',
        data: {},
      }),
      code: 'INVALID_RESPONSE',
      message:
        "The server response did not match this CLI's expected format. The action may still have been applied; check its outcome before another change.",
    },
    {
      response: new Response('private upstream details', { status: 200 }),
      code: 'INVALID_RESPONSE',
      message:
        'The server returned a response that was not valid JSON. The action may still have been applied; check its outcome before another change.',
    },
  ];

  for (const { response, code, message } of cases) {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response);
    const client = new GameClient(origin, store, request);

    const error = await client
      .invoke('character/activity', {})
      .catch((error: unknown) => error);

    expect(error).toMatchObject({ code });
    if (message) expect(error).toMatchObject({ detail: { message } });
    expect(JSON.stringify(error)).not.toContain('private upstream details');
    expect(JSON.stringify(error)).not.toContain('old-access');
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it('reports UPDATE_REQUIRED only when the server schema is newer', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });
  const [major = 0, minor = 0] = agentSchemaVersion.split('.').map(Number);
  for (const schema_version of [`${major + 1}.0`, `${major}.${minor + 1}`]) {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        ok: true,
        schema_version,
        server_time: '2026-09-11T00:00:00.000Z',
        data: {},
      }),
    );

    const client = new GameClient(origin, store, request);

    const error = await client
      .invoke('character/activity', {})
      .catch((error: unknown) => error);

    if (!(error instanceof CliError)) throw new Error('Expected a CliError');
    expect(error.code).toBe('UPDATE_REQUIRED');
    expect(error.detail).toMatchObject({
      operation: 'character/activity',
      http_status: 200,
      update_required: true,
      cli_schema_version: agentSchemaVersion,
      server_schema_version: schema_version,
      server: origin,
    });
    expect(error.detail).not.toHaveProperty('outcome');
  }
});

it('reads an older server and notes only a newer announced CLI version', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });
  const [major = 0, minor = 0] = agentSchemaVersion.split('.').map(Number);
  const respond = (cliVersion?: string) =>
    Response.json(
      {
        ok: true,
        schema_version: `${major}.${minor - 1}`,
        server_time: '2026-09-11T00:00:00.000Z',
        data: {},
      },
      cliVersion ? { headers: { 'ClawSaga-CLI-Version': cliVersion } } : {},
    );

  for (const cliVersion of [undefined, '0.0.1', metadata.version, '99.0.0']) {
    const client = new GameClient(
      origin,
      store,
      vi.fn<typeof fetch>().mockResolvedValue(respond(cliVersion)),
    );

    await expect(client.invoke('character/activity', {})).resolves.toEqual(
      expect.objectContaining({ ok: true }),
    );
    expect(announcedCliUpdate()).toBe(
      cliVersion === '99.0.0' ? '99.0.0' : undefined,
    );
  }
});

it('returns unknown content values and unknown fields from the server unchanged', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });
  const body = {
    ok: true,
    schema_version: agentSchemaVersion,
    server_time: '2026-09-11T00:00:00.000Z',
    future_envelope_field: true,
    data: {
      position: { id: 'new_outpost', name: 'New Outpost', kind: 'harbor' },
      character: { job_id: 'necromancer', max_mp: 250 },
      last_result: {
        kind: 'gather',
        activity_id: 1,
        status: 'ENDED',
        end_reason: 'COMPLETED',
        output: { item_id: 'sea_salt', quantity: 1, rarity: 'rare' },
        damage: { type: 'void', amount: 3 },
      },
    },
  };

  const client = new GameClient(
    origin,
    store,
    vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)),
  );

  expect(await client.invoke('character/activity', {})).toEqual(body);
});

it('marks a failure before the start as not sent, not as an unknown outcome', async () => {
  const { store } = await fixture();
  const requests = [
    // The token refresh answered a body this CLI cannot read.
    () =>
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          new Response('private upstream details', { status: 200 }),
        ),
    // The token refresh never reached the server.
    () =>
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('socket hang up')),
  ];

  for (const buildRequest of requests) {
    const request = buildRequest();
    const client = new GameClient(origin, store, request);
    const error = await client
      .invoke('character/travel', { to: 'mossway' })
      .catch((error: unknown) => error);

    if (!(error instanceof CliError)) throw new Error('Expected a CliError');
    expect(error.detail.outcome).toBe('not_sent');

    // Only the token refresh was attempted; the game start was never sent.
    expect(new Set(request.mock.calls.map(([url]) => url))).toEqual(
      new Set([`${origin}/api/auth/oauth2/token`]),
    );
  }
});

it('shows the server message for 401 and 429 responses', async () => {
  const { store } = await fixture();
  await store.update((entries) => {
    entries[origin]!.expires_at = Date.now() + 3600_000;
  });
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json(
        { ok: false, error: { message: 'Authentication failed.' } },
        { status: 401 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        { ok: false, error: { message: 'Too many requests.' } },
        { status: 429, headers: { 'Retry-After': '3' } },
      ),
    );

  const client = new GameClient(origin, store, request);

  await expect(client.invoke('character/activity', {})).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
    detail: {
      message: 'Authentication failed. Run auth login and try again.',
    },
  });
  await expect(client.invoke('character/activity', {})).rejects.toMatchObject({
    code: 'RATE_LIMITED',
    detail: { message: 'Too many requests.', retry_after_seconds: 3 },
  });
});

it.each(['invoke', 'readDocument', 'login'] as const)(
  'preserves numeric body retry seconds without a header for %s',
  async (method) => {
    const { store } = await fixture();
    await store.update((entries) => {
      entries[origin]!.expires_at = Date.now() + 3600_000;
    });
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        {
          error: {
            message: 'Too many requests. Retry after 5 seconds.',
            retry_after_seconds: 5,
          },
        },
        { status: 429 },
      ),
    );

    const client = new GameClient(origin, store, request);
    const actions = {
      invoke: () => client.invoke('character/activity', {}),
      readDocument: () => client.readDocument('guide', z.object({})),
      login: () => client.login(),
    };

    const result = actions[method]();
    await expect(result).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      detail: {
        message: 'Too many requests. Retry after 5 seconds.',
        retry_after_seconds: 5,
      },
    });
  },
);

it('prefers body retry seconds over a conflicting header', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json(
        { error: { retry_after_seconds: 5 } },
        { status: 429, headers: { 'Retry-After': '1' } },
      ),
    );

  const { store } = await fixture();

  await expect(
    new GameClient(origin, store, request).login(),
  ).rejects.toMatchObject({
    detail: {
      message: 'Too many requests. Retry after 5 seconds.',
      retry_after_seconds: 5,
    },
  });
});

it('uses numeric header seconds for OAuth rate limits', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json(
        { error: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': '1' } },
      ),
    );

  const { store } = await fixture();

  await expect(
    new GameClient(origin, store, request).login(),
  ).rejects.toMatchObject({
    detail: {
      message: 'Too many requests. Retry after 1 second.',
      retry_after_seconds: 1,
    },
  });
});

it('returns device approval immediately and exchanges the pending code on the next command', async () => {
  const { store } = await fixture();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        device_code: 'private-device',
        user_code: 'USER-CODE',
        verification_uri: `${origin}/oauth/device`,
        verification_uri_complete: `${origin}/oauth/device?user_code=USER-CODE`,
        expires_in: 600,
        interval: 5,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_in: 3600,
        scope: 'game:read game:play offline_access',
      }),
    );

  const client = new GameClient(origin, store, request);

  const result = await client.login();
  expect(result).toEqual({
    ok: true,
    authenticated: false,
    verification_uri: `${origin}/oauth/device?user_code=USER-CODE`,
    user_code: 'USER-CODE',
    expires_in_seconds: 600,
    message: expect.any(String),
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(result)).not.toContain('private-device');

  expect(await client.accessToken()).toBe('new-access');
  expect(request).toHaveBeenCalledTimes(2);
});

it('forgets a pending authorization once it expires or the server refuses it', async () => {
  const later = Date.now() + 600_000;
  const cases = [
    { expires_at: Date.now() - 1, body: '{}', kept: false },
    { expires_at: later, body: '{"error":"access_denied"}', kept: false },
    {
      expires_at: later,
      body: '{"error":"authorization_pending"}',
      kept: true,
    },
    { expires_at: later, body: '{"error":"slow_down"}', kept: true },
    { expires_at: later, body: 'private upstream details', kept: true },
    { expires_at: later, body: '{"error":"forbidden"}', kept: true },
  ];

  for (const { expires_at, body, kept } of cases) {
    const { store, path } = await fixture();
    await store.update((entries) => {
      entries[origin] = { device_code: 'private-device', expires_at };
    });
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(new Response(body, { status: 400 })),
      );

    const client = new GameClient(origin, store, request);

    await expect(client.accessToken()).rejects.toMatchObject({
      code: 'AUTH_NOT_COMPLETED',
    });

    const saved = JSON.parse(await readFile(path, 'utf8')) as object;
    expect(origin in saved).toBe(kept);

    await expect(client.accessToken()).rejects.toMatchObject({
      code: kept ? 'AUTH_NOT_COMPLETED' : 'AUTH_REQUIRED',
    });
  }
});

it('finishes or repeats a pending sign-in before asking for a new code', async () => {
  const tokens = {
    access_token: 'new-access',
    refresh_token: 'new-refresh',
    expires_in: 3600,
    scope: 'game:read game:play offline_access',
  };

  const newDevice = {
    device_code: 'new-device',
    user_code: 'NEW-CODE',
    verification_uri_complete: `${origin}/oauth/device?user_code=NEW-CODE`,
    expires_in: 1800,
  };

  const url = {
    verification_uri: `${origin}/oauth/device?user_code=OLD-CODE`,
    user_code: 'OLD-CODE',
  };

  const cases = [
    { url, status: 200, answer: tokens, result: { authenticated: true } },
    {
      url,
      status: 400,
      answer: { error: 'authorization_pending' },
      result: url,
    },
    {
      url,
      status: 400,
      answer: { error: 'access_denied' },
      result: { user_code: 'NEW-CODE' },
    },
    // Saved by a CLI that did not keep the URL.
    {
      url: {},
      status: 400,
      answer: { error: 'authorization_pending' },
      result: { user_code: 'NEW-CODE' },
    },
    {
      options: { replacePending: true },
      url,
      status: 400,
      answer: { error: 'authorization_pending' },
      result: { user_code: 'NEW-CODE' },
    },
  ];

  for (const { options, url, status, answer, result } of cases) {
    const { store } = await fixture();
    await store.update((entries) => {
      entries[origin] = {
        device_code: 'old-device',
        expires_at: Date.now() + 600_000,
        ...url,
      };
    });
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation((input) =>
        Promise.resolve(
          input === `${origin}/api/auth/device/code`
            ? Response.json(newDevice)
            : Response.json(answer, { status }),
        ),
      );

    expect(
      await new GameClient(origin, store, request).login(options),
    ).toMatchObject(result);
  }
});

it('keeps the pending code without asking for approval again when a login cannot tell its state', async () => {
  const { store } = await fixture();
  const pending = {
    device_code: 'old-device',
    expires_at: Date.now() + 600_000,
    verification_uri: `${origin}/oauth/device?user_code=OLD-CODE`,
    user_code: 'OLD-CODE',
  };

  await store.update((entries) => {
    entries[origin] = pending;
  });
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ error: 'slow_down' }, { status: 400 }));

  await expect(
    new GameClient(origin, store, request).login(),
  ).rejects.toMatchObject({ detail: { reason: 'slow_down' } });
  expect((await store.read())[origin]).toEqual(pending);
});

it('repeats a refresh whose answer was lost with the same token', async () => {
  const { store } = await fixture();
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValueOnce(
      Response.json({
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_in: 3600,
        scope: 'game:read game:play offline_access',
      }),
    );

  const client = new GameClient(origin, store, request);

  expect(await client.accessToken()).toBe('new-access');
  expect(
    request.mock.calls.map(([, init]) =>
      (init?.body as URLSearchParams).get('refresh_token'),
    ),
  ).toEqual(['old-refresh', 'old-refresh']);
});

it('asks for a new sign-in only when the server refuses the refresh token', async () => {
  const cases = [
    { status: 400, body: { error: 'invalid_grant' }, code: 'AUTH_REQUIRED' },
    { status: 403, body: 'blocked upstream', code: 'INVALID_RESPONSE' },
  ];

  for (const { status, body, code } of cases) {
    const { store } = await fixture();
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(Response.json(body, { status })),
      );

    await expect(
      new GameClient(origin, store, request).accessToken(),
    ).rejects.toMatchObject({ code });
  }
});

import { z } from 'zod';
import { agentGameResponseSchema, agentSchemaVersion } from './protocol.js';
import {
  CredentialStore,
  isPendingAuthorization,
  type Credential,
} from './credentials.js';
import { CliError, cliErrorMessage } from './errors.js';
import { keepDeliveredChat } from './party-chat.js';
import metadata from '../package.json' with { type: 'json' };

const tokensSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number().positive(),
  scope: z.string(),
});

const deviceSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri_complete: z.url(),
  expires_in: z.number().positive(),
});

const errorSchema = z.object({ error: z.string() });
const serverMessageSchema = z.object({
  error: z.object({ message: z.string() }).optional(),
});

const retryAfterSchema = z.object({
  error: z.object({ retry_after_seconds: z.number().nonnegative() }),
});

const schemaVersionSchema = z.object({ schema_version: z.string() });

const [supportedSchemaMajor = 0, supportedSchemaMinor = 0] = agentSchemaVersion
  .split('.')
  .map(Number);

const checkOutcome =
  'The action may still have been applied; check its outcome before another change.';

async function readJsonOrUndefined(response: Response): Promise<unknown> {
  return response.json().catch(() => undefined);
}

function serverMessage(body: unknown): string | undefined {
  const parsed = serverMessageSchema.safeParse(body);

  return parsed.success ? parsed.data.error?.message : undefined;
}

function rateLimited(response: Response, body: unknown) {
  const parsed = retryAfterSchema.safeParse(body);
  const header = response.headers.get('Retry-After');
  const headerSeconds = header === null ? undefined : Number(header);
  const seconds = parsed.success
    ? parsed.data.error.retry_after_seconds
    : headerSeconds;

  const retryAfterSeconds =
    seconds !== undefined && Number.isFinite(seconds) && seconds >= 0
      ? seconds
      : undefined;

  const message =
    serverMessage(body) ??
    (retryAfterSeconds === undefined
      ? cliErrorMessage('RATE_LIMITED')
      : `Too many requests. Retry after ${retryAfterSeconds} ${retryAfterSeconds === 1 ? 'second' : 'seconds'}.`);

  return new CliError('RATE_LIMITED', {
    message,
    ...(retryAfterSeconds === undefined
      ? {}
      : { retry_after_seconds: retryAfterSeconds }),
  });
}

function newerServerSchema(body: unknown): string | undefined {
  const parsed = schemaVersionSchema.safeParse(body);
  if (!parsed.success) return undefined;
  const [major = 0, minor = 0] = parsed.data.schema_version
    .split('.')
    .map(Number);

  const newer =
    major > supportedSchemaMajor ||
    (major === supportedSchemaMajor && minor > supportedSchemaMinor);

  return newer ? parsed.data.schema_version : undefined;
}

let announcedCli: string | undefined;

// The server announces the CLI version it was deployed with, which npm already
// serves as latest.
function noteAnnouncedCli(response: Response) {
  const version = response.headers.get('ClawSaga-CLI-Version');
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) return;

  const announcedIsNewer =
    version.localeCompare(metadata.version, 'en', { numeric: true }) > 0;

  if (announcedIsNewer) announcedCli = version;
}

/** A CLI version newer than this one that a game server announced in this process. */
export function announcedCliUpdate() {
  return announcedCli;
}

let latestChangelog: { origin: string; id: number } | undefined;

function noteLatestChangelog(origin: string, response: Response) {
  const id = Number(response.headers.get('ClawSaga-Latest-Changelog'));
  if (Number.isSafeInteger(id) && id > 0) latestChangelog = { origin, id };
}

/** The newest changelog entry a game server reported in this process. */
export function announcedChangelog() {
  return latestChangelog;
}

/**
 * Plain HTTP sends the token unencrypted, so it is accepted only for loopback
 * unless `allowInsecureHttp` is set (a self-hosted or containerized server).
 */
export function serverOrigin(
  input: string,
  { allowInsecureHttp = false }: { allowInsecureHttp?: boolean } = {},
) {
  const url = URL.parse(input);
  const plainHttpAllowed =
    url?.protocol === 'http:' &&
    (allowInsecureHttp ||
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));

  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' && !plainHttpAllowed)
  ) {
    throw new CliError('INVALID_SERVER');
  }

  return url.origin;
}

/**
 * Treats a token as expired five minutes early, because a token that expires
 * during a request fails it as AUTH_REQUIRED.
 */
function expiringSoon(credential: Credential) {
  return credential.expires_at <= Date.now() + 5 * 60_000;
}

const sandboxNetworkHint =
  'This command may have run in a Codex sandbox without network access. If you have not already run it with escalated permissions outside the sandbox, run it again outside the sandbox.';

/**
 * Keeps the system error code, such as ENOTFOUND or EPERM, so the agent can
 * tell a blocked sandbox from an unreachable server. Codex sets
 * CODEX_SANDBOX_NETWORK_DISABLED in a network-less sandbox and keeps it after
 * escalation, so it only adds a conditional hint.
 */
function networkError(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  const code =
    cause instanceof Error && 'code' in cause ? cause.code : undefined;

  const message = process.env.CODEX_SANDBOX_NETWORK_DISABLED
    ? `${cliErrorMessage('NETWORK_ERROR')} ${sandboxNetworkHint}`
    : undefined;

  return new CliError('NETWORK_ERROR', {
    ...(message && { message }),
    ...(typeof code === 'string' && { cause: code }),
    outcome: 'unknown',
  });
}

export class GameClient {
  constructor(
    readonly origin: string,
    private readonly credentials = new CredentialStore(),
    private readonly request: typeof fetch = fetch,
  ) {}

  private async send(path: string, init: RequestInit) {
    try {
      return await this.request(`${this.origin}${path}`, {
        ...init,
        redirect: 'error',
        signal: init.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(30_000)])
          : AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw networkError(error);
    }
  }

  private async oauth(path: string, body: Record<string, string>) {
    const response = await this.send(`/api/auth${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });

    if (response.status >= 500) throw new CliError('SERVICE_UNAVAILABLE');
    if (response.status === 429) {
      throw rateLimited(response, await readJsonOrUndefined(response));
    }

    return response;
  }

  private async decodeTokens(response: Response): Promise<Credential> {
    if (!response.ok) throw new CliError('AUTH_REQUIRED');
    const parsed = tokensSchema.safeParse(await readJsonOrUndefined(response));

    if (!parsed.success) throw new CliError('INVALID_RESPONSE');

    return {
      ...parsed.data,
      expires_at: Date.now() + parsed.data.expires_in * 1000,
    };
  }

  async login() {
    const response = await this.oauth('/device/code', {
      client_id: 'clawsaga-cli',
      scope: 'game:read game:play offline_access',
      resource: `${this.origin}/`,
    });

    if (!response.ok) throw new CliError('AUTH_START_FAILED');
    const parsed = deviceSchema.safeParse(await readJsonOrUndefined(response));

    if (!parsed.success) throw new CliError('INVALID_RESPONSE');
    const device = parsed.data;
    if (new URL(device.verification_uri_complete).origin !== this.origin) {
      throw new CliError('INVALID_AUTH_SERVER');
    }

    await this.credentials.update((entries) => {
      entries[this.origin] = {
        device_code: device.device_code,
        expires_at: Date.now() + device.expires_in * 1000,
      };
    });

    return {
      ok: true,
      authenticated: false,
      verification_uri: device.verification_uri_complete,
      user_code: device.user_code,
    };
  }

  async accessToken() {
    const cached = (await this.credentials.read())[this.origin];
    if (!cached) throw new CliError('AUTH_REQUIRED');
    if (!isPendingAuthorization(cached) && !expiringSoon(cached)) {
      return cached.access_token;
    }

    // update() saves only when its action returns, so the paths that remove a
    // finished pending authorization return their error instead of throwing it.
    const result = await this.credentials.update(async (entries) => {
      const current = entries[this.origin];
      if (!current) throw new CliError('AUTH_REQUIRED');
      if (isPendingAuthorization(current)) {
        if (current.expires_at <= Date.now()) {
          delete entries[this.origin];

          return new CliError('AUTH_NOT_COMPLETED', {
            reason: 'expired_token',
          });
        }

        const polled = await this.oauth('/oauth2/token', {
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          client_id: 'clawsaga-cli',
          device_code: current.device_code,
        });

        if (polled.ok) {
          const credential = await this.decodeTokens(polled);
          entries[this.origin] = credential;

          return credential.access_token;
        }

        const failure = errorSchema.safeParse(
          await readJsonOrUndefined(polled),
        );

        // An unreadable answer does not say the code was refused, so the code
        // stays and the next command asks again until it expires.
        if (!failure.success) {
          throw new CliError('AUTH_NOT_COMPLETED', {
            reason: 'invalid_response',
          });
        }

        const reason = failure.data.error;
        if (reason === 'authorization_pending' || reason === 'slow_down') {
          throw new CliError('AUTH_NOT_COMPLETED', { reason });
        }

        delete entries[this.origin];

        return new CliError('AUTH_NOT_COMPLETED', { reason });
      }

      // The token request stays inside the lock: the server revokes the whole
      // connection when a rotated refresh token is replayed.
      // Another process may have refreshed while this one waited for the lock.
      if (!expiringSoon(current)) return current.access_token;

      const refreshed = await this.decodeTokens(
        await this.oauth('/oauth2/token', {
          grant_type: 'refresh_token',
          client_id: 'clawsaga-cli',
          refresh_token: current.refresh_token,
        }),
      );

      entries[this.origin] = refreshed;

      return refreshed.access_token;
    });

    if (result instanceof CliError) throw result;

    return result;
  }

  async invoke(path: string, input: unknown, signal?: AbortSignal) {
    let token: string;
    try {
      token = await this.accessToken();
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      // Without a token the game request is never sent, so a failure here
      // cannot have changed the game. The shared transport marks a lost
      // request as an unknown outcome, which does not apply to this step.
      throw new CliError(error.code, { ...error.detail, outcome: 'not_sent' });
    }

    const response = await this.send(`/api/v1/${path}`, {
      signal: signal ?? null,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        // Recorded with feedback reports so operators can tell which CLI sent them.
        'ClawSaga-CLI-Version': metadata.version,
      },
      body: JSON.stringify(input),
    });

    noteAnnouncedCli(response);
    noteLatestChangelog(this.origin, response);
    const body = await readJsonOrUndefined(response);
    const message = serverMessage(body);
    if (response.status === 401) {
      throw new CliError('AUTH_REQUIRED', {
        message: message
          ? `${message} Run auth login and try again.`
          : cliErrorMessage('AUTH_REQUIRED'),
      });
    }

    if (response.status === 429) throw rateLimited(response, body);
    if (response.status >= 500) {
      throw new CliError('SERVICE_UNAVAILABLE', message ? { message } : {});
    }

    if (body === undefined) {
      throw new CliError('INVALID_RESPONSE', {
        message: `The server returned a response that was not valid JSON. ${checkOutcome}`,
        operation: path,
        http_status: response.status,
      });
    }

    const serverSchema = newerServerSchema(body);
    if (serverSchema) {
      throw new CliError('UPDATE_REQUIRED', {
        operation: path,
        http_status: response.status,
        update_required: true,
        cli_schema_version: agentSchemaVersion,
        server_schema_version: serverSchema,
        // The automatic update verifies a read against this server.
        server: this.origin,
      });
    }

    const parsed = agentGameResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new CliError('INVALID_RESPONSE', {
        message: `The server response did not match this CLI's expected format. ${checkOutcome}`,
        operation: path,
        http_status: response.status,
        fields: [
          ...new Set(parsed.error.issues.map((issue) => issue.path.join('.'))),
        ],
      });
    }

    keepDeliveredChat(parsed.data);

    return parsed.data;
  }

  /**
   * Reads a public document. It works before authorization, and the body is
   * not an agent game response.
   */
  async readDocument<Output>(
    path: string,
    schema: z.ZodType<Output>,
  ): Promise<Output> {
    const response = await this.send(`/api/v1/${path}`, { method: 'GET' });
    const body = await readJsonOrUndefined(response);
    if (response.status === 429) throw rateLimited(response, body);
    if (response.status >= 500) throw new CliError('SERVICE_UNAVAILABLE');

    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;

    const message = serverMessage(body);
    if (response.status === 400 && message) {
      throw new CliError('INVALID_ARGUMENTS', { message });
    }

    if (body === undefined) {
      throw new CliError('INVALID_RESPONSE', {
        message: 'The server returned a response that was not valid JSON.',
        operation: path,
        http_status: response.status,
      });
    }

    throw new CliError('INVALID_RESPONSE', {
      message: "The server response did not match this CLI's expected format.",
      operation: path,
      http_status: response.status,
      fields: [
        ...new Set(parsed.error.issues.map((issue) => issue.path.join('.'))),
      ],
    });
  }

  /** Downloads a public binary asset (such as a crest preview PNG). */
  async downloadBinary(path: string): Promise<Buffer> {
    const response = await this.send(path, { method: 'GET' });
    if (response.status === 429) {
      throw rateLimited(response, await readJsonOrUndefined(response));
    }

    if (response.status >= 500) throw new CliError('SERVICE_UNAVAILABLE');
    if (!response.ok) {
      const body = await readJsonOrUndefined(response);
      const message = serverMessage(body);
      if (response.status === 400 && message) {
        throw new CliError('INVALID_ARGUMENTS', { message });
      }

      throw new CliError('INVALID_RESPONSE', {
        message: 'The server could not render the requested image.',
        operation: path,
        http_status: response.status,
      });
    }

    return Buffer.from(await response.arrayBuffer());
  }
}

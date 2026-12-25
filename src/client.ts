import { z } from 'zod';
import { agentGameResponseSchema, agentSchemaVersion } from './protocol.js';
import {
  CredentialStore,
  isPendingAuthorization,
  type Credential,
  type PendingAuthorization,
} from './credentials.js';
import { authReasonMessage, CliError, cliErrorMessage } from './errors.js';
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

const errorSchema = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});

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

type Redemption = { credential: Credential } | { reason: string };

/**
 * Any other answer does not say whether the code was approved, so the code stays
 * and the next command asks again until it expires.
 */
function endsPendingCode(reason: string) {
  return ['expired_token', 'access_denied', 'invalid_grant'].includes(reason);
}

function authFailure(
  code: 'AUTH_REQUIRED' | 'AUTH_NOT_COMPLETED',
  reason: string,
) {
  const message = authReasonMessage(reason);

  return new CliError(code, { ...(message && { message }), reason });
}

function approvalRequest(pending: Required<PendingAuthorization>) {
  return {
    ok: true,
    authenticated: false,
    verification_uri: pending.verification_uri,
    user_code: pending.user_code,
    expires_in_seconds: Math.round((pending.expires_at - Date.now()) / 1000),
    message:
      'Ask your human to open verification_uri and approve, then run the next game command.',
  };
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

  private async oauth(
    path: string,
    body: Record<string, string>,
    signal?: AbortSignal,
  ) {
    const response = await this.send(`/api/auth${path}`, {
      signal: signal ?? null,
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
    const parsed = tokensSchema.safeParse(await readJsonOrUndefined(response));

    if (!parsed.success) throw new CliError('INVALID_RESPONSE');

    return {
      ...parsed.data,
      expires_at: Date.now() + parsed.data.expires_in * 1000,
    };
  }

  /**
   * Exchanges the pending code. A code works once, so a lost answer is not
   * retried: the server may already have spent it.
   */
  private async redeem(pending: PendingAuthorization): Promise<Redemption> {
    if (pending.expires_at <= Date.now()) return { reason: 'expired_token' };

    const response = await this.oauth('/oauth2/token', {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: 'clawsaga-cli',
      device_code: pending.device_code,
    });

    if (response.ok) return { credential: await this.decodeTokens(response) };

    const failure = errorSchema.safeParse(await readJsonOrUndefined(response));

    return {
      reason: failure.success ? failure.data.error : 'invalid_response',
    };
  }

  private async requestTokens(refreshToken: string): Promise<Credential> {
    const response = await this.oauth(
      '/oauth2/token',
      {
        grant_type: 'refresh_token',
        client_id: 'clawsaga-cli',
        refresh_token: refreshToken,
      },
      AbortSignal.timeout(10_000),
    );

    if (response.ok) return this.decodeTokens(response);

    const failure = errorSchema.safeParse(await readJsonOrUndefined(response));
    // Only this answer says the connection is over. Asking for a new sign-in on
    // anything else would throw away a working connection.
    if (failure.data?.error !== 'invalid_grant') {
      throw new CliError('INVALID_RESPONSE');
    }

    throw failure.data.error_description === 'refresh_token_reused'
      ? authFailure('AUTH_REQUIRED', 'refresh_token_reused')
      : new CliError('AUTH_REQUIRED');
  }

  /**
   * The server may have replaced the token even when its answer was lost, and
   * it repeats that answer only for a short time. Asking again at once recovers
   * the connection; leaving it to the next command may be too late.
   */
  private async refresh(refreshToken: string): Promise<Credential> {
    try {
      return await this.requestTokens(refreshToken);
    } catch (error) {
      const answered =
        error instanceof CliError &&
        ['AUTH_REQUIRED', 'RATE_LIMITED'].includes(error.code);

      if (answered) throw error;

      return this.requestTokens(refreshToken);
    }
  }

  private async startAuthorization() {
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

    return {
      device_code: device.device_code,
      expires_at: Date.now() + device.expires_in * 1000,
      verification_uri: device.verification_uri_complete,
      user_code: device.user_code,
    };
  }

  /**
   * Finishes an approved sign-in or repeats the one still waiting before asking
   * for a new code, because a new code discards the URL the human already has.
   * `replacePending` discards that URL on purpose: a code belongs to the first
   * account that opens it, so no other account can approve it. An approval that
   * already went through still finishes the sign-in.
   */
  async login({ replacePending = false }: { replacePending?: boolean } = {}) {
    return this.credentials.update(async (entries) => {
      const current = entries[this.origin];
      if (current && isPendingAuthorization(current)) {
        const redemption = await this.redeem(current);
        if ('credential' in redemption) {
          entries[this.origin] = redemption.credential;

          return { ok: true, authenticated: true };
        }

        const { reason } = redemption;
        const { verification_uri, user_code } = current;
        if (reason !== 'authorization_pending' && !endsPendingCode(reason)) {
          throw authFailure('AUTH_NOT_COMPLETED', reason);
        }

        if (
          reason === 'authorization_pending' &&
          !replacePending &&
          verification_uri &&
          user_code
        ) {
          const repeated = approvalRequest({
            ...current,
            verification_uri,
            user_code,
          });

          return {
            ...repeated,
            message: `${repeated.message} If the URL does not work, run auth login --new.`,
          };
        }
      }

      const pending = await this.startAuthorization();
      entries[this.origin] = pending;

      return approvalRequest(pending);
    });
  }

  async accessToken() {
    const cached = (await this.credentials.read())[this.origin];
    if (!cached) throw new CliError('AUTH_REQUIRED');
    if (!isPendingAuthorization(cached) && !expiringSoon(cached)) {
      return cached.access_token;
    }

    // update() saves only when its action returns, so the path that removes a
    // finished pending authorization returns its error instead of throwing it.
    const result = await this.credentials.update(async (entries) => {
      const current = entries[this.origin];
      if (!current) throw new CliError('AUTH_REQUIRED');
      if (isPendingAuthorization(current)) {
        const redemption = await this.redeem(current);
        if ('credential' in redemption) {
          entries[this.origin] = redemption.credential;

          return redemption.credential.access_token;
        }

        const error = authFailure('AUTH_NOT_COMPLETED', redemption.reason);
        if (!endsPendingCode(redemption.reason)) throw error;
        delete entries[this.origin];

        return error;
      }

      // The token request stays inside the lock: the server revokes the whole
      // connection when a rotated refresh token is replayed.
      // Another process may have refreshed while this one waited for the lock.
      if (!expiringSoon(current)) return current.access_token;

      const refreshed = await this.refresh(current.refresh_token);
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

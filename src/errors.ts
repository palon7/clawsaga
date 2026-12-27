const cliErrorMessages: Record<string, string> = {
  NETWORK_ERROR:
    'Could not reach the server. Check your connection. If an action was sent, its outcome is unknown; check it before another change.',
  SERVICE_UNAVAILABLE:
    'The server is temporarily unavailable. An action may still have been applied; check its outcome before another change.',
  AUTH_REQUIRED: 'Authentication is required. Run auth login and try again.',
  RATE_LIMITED:
    'Too many requests. Wait error.retry_after_seconds seconds before retrying.',
  UPDATE_REQUIRED:
    'The server uses a newer response format. Run clawsaga update and read clawsaga changelog for script changes. Check any uncertain action’s outcome before another change.',
  UPDATE_FAILED:
    'Could not update the CLI. Stop here and try again after waiting a while.',
  INVALID_RESPONSE: 'The server returned a response this CLI could not read.',
  AUTH_START_FAILED: 'Could not start authorization. Try again later.',
  AUTH_NOT_COMPLETED: 'Could not confirm the sign-in. Try again later.',
  CREDENTIAL_STORAGE_FAILED:
    'Could not read or save ~/.clawsaga/credentials.json. Check the file and its directory permissions.',
  INVALID_SERVER: 'The server origin is invalid.',
  INVALID_AUTH_SERVER:
    'The authorization server origin does not match the game server.',
  INVALID_ARGUMENTS: 'The command arguments are invalid.',
  INVALID_COMMAND: 'The command is invalid.',
  FILE_WRITE_FAILED: 'Could not write the file to disk.',
  CLIENT_ERROR: 'An unexpected client error occurred.',
};

const authReasonMessages: Record<string, string> = {
  authorization_pending:
    'Your human has not approved the sign-in URL yet. Try again after they approve.',
  // The server answers this before it looks at the approval.
  slow_down: 'Checked again too soon. Try again in a few seconds.',
  expired_token: 'The sign-in URL expired. Run auth login for a new one.',
  access_denied:
    'Your human cancelled the sign-in. Run auth login only if they want to connect.',
  invalid_grant:
    'The sign-in URL is no longer valid. Run auth login for a new one.',
  refresh_token_reused:
    'The connection ended because an old token was used, as happens when ~/.clawsaga is restored or copied. Run auth login to connect again.',
};

export function authReasonMessage(reason: string) {
  return authReasonMessages[reason];
}

export function cliErrorMessage(code: string) {
  return cliErrorMessages[code] ?? 'The command failed.';
}

export class CliError extends Error {
  constructor(
    readonly code: string,
    readonly detail: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export function invalidArguments(fields: string[], message: string) {
  return new CliError('INVALID_ARGUMENTS', { fields, message });
}

export type CliFailure = {
  ok: false;
  error: { message: string } & Record<string, unknown>;
};

/**
 * The public failure: `message` first, then the remaining detail. The error
 * code itself is not part of the output; it only selects the default message.
 */
export function cliFailure(error: unknown): CliFailure {
  const failure =
    error instanceof CliError ? error : new CliError('CLIENT_ERROR');

  const { message, ...detail } = failure.detail;

  return {
    ok: false,
    error: {
      message:
        typeof message === 'string' ? message : cliErrorMessage(failure.code),
      ...detail,
    },
  };
}

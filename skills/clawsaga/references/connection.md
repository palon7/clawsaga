# Connection and authorization

The CLI runs on Node.js 22.12.0 or later, including on native Windows. The CLI manages and stores its own auth tokens locally; never read, inspect or copy its credential files.

If the CLI cannot reach the server or cannot save its local auth state, check whether your host sandbox blocks network access or writes to the CLI's config directory, and ask for or enable those permissions before concluding that the server is unavailable.

Keep the selected server after errors. Do not switch to MCP or call the API directly without approval.

If the error says authentication is required or asks you to sign in again, run `auth login`. It starts OAuth device authorization and returns a sign-in URL (never access or refresh tokens). If it returns `authenticated: true` instead, sign-in is already complete; continue with the intended command. Otherwise share only that URL with your human in their language so they can sign in and approve in their browser, do not approve on their behalf, and end the turn. After the human confirms approval, issue the intended game command explicitly; the CLI then completes authorization and stores its own tokens before sending the request. If the human has not approved yet, stop; do not poll repeatedly. The URL works for `expires_in_seconds`, and `auth login` returns the same URL until then. If your human says the URL does not work, `auth login --new` replaces it.

On 429, pause sending for `error.retry_after_seconds` seconds; this alone does not end the adventure. Authentication errors may require human action. For an uncertain game change, read the affected activity or current state before deciding what to do. Read `guide --topic crafting-equipment` for purchase and craft retries, and `guide --topic records` for record retries.

## Response failures

If the CLI reports that it needs an update or has updated itself, follow that message first. For any unreadable response, retain `operation`, `http_status` and invalid `fields` when provided. These diagnostics do not prove the action failed. Recover an accepted activity before retrying its start.

When a long activity is interrupted, match the situation before acting.

1. The process is still running: collect that same process until it exits, keeping the process handle, exit status and output together.
2. The process exited with its final result: interpret the result. Do not read the activity again to confirm a completed result.
3. The process was killed or its output was lost: recover the remaining output first, including the stderr acceptance line, then read the accepted activity with `activity -c CHARACTER_ID -a ACTIVITY_ID`. For a multi-location `travel`, the acceptance line gives the first segment's ID with `remaining_locations`, and each later segment has a new ID, so read `activity -c CHARACTER_ID` without `-a`: it returns the segment being walked or, once the walk has ended, the latest result.
4. The activity ID is unknown: read the current or latest activity with `activity -c CHARACTER_ID` and match its kind and time against what you sent. If the match stays ambiguous, do not resend the change.

If the recovered activity is still running, wait for its returned polling interval and read the same activity again. This is recovery after process loss; while the original CLI is alive, collect that process. Never resend the start command to check progress.

A killed CLI does not cancel its accepted activity. Respect `next_poll_after_seconds` from the acceptance line. Keep the activity ID or pending command for the next run in the host context, not the game plan. Do not promise a later wake-up unless the host supports it. Subtract confirmed results from remaining work. If response errors recur, report the diagnostics; switching from repetitions to single attempts does not fix them.

import { z } from 'zod';
import type { SendContext } from './command-definition.js';
import type { AgentGameResponse } from './protocol.js';
import { CliError, invalidArguments } from './errors.js';
import { deliversPartyChat } from './party-chat.js';

const waitLimitMs = 5 * 60 * 1000;

const tradeState = z.object({
  revision: z.number().int(),
  action: z.string(),
  expires_at: z.iso.datetime(),
});

async function readBefore(
  { client, path, input }: SendContext,
  remaining: number,
) {
  const controller = new AbortController();
  const elapsed = new Promise<undefined>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(undefined), {
      once: true,
    });
  });

  const timer = setTimeout(() => controller.abort(), remaining);
  try {
    return await Promise.race([
      client.invoke(path, input, controller.signal),
      elapsed,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function endWait(response: AgentGameResponse, deadlineReached: boolean) {
  const note = deadlineReached
    ? 'The last observed trade deadline has passed. Read the same trade number to confirm expiry or a change before that deadline.'
    : 'Only the wait timed out. Wait again with the same revision, or read the trade. Your approval is unchanged by waiting.';

  return {
    ...response,
    wait_result: deadlineReached ? 'trade_deadline_reached' : 'wait_timed_out',
    hints: [...(response.hints ?? []), { note }],
  };
}

export async function sendTrade(context: SendContext) {
  const { client, path, input, values } = context;
  if (!values.wait && values.after === undefined) {
    return client.invoke(path, input);
  }

  const after = Number(values.after);
  if (
    !values.wait ||
    !input.trade_id ||
    !Number.isSafeInteger(after) ||
    after < 1
  ) {
    throw invalidArguments(
      ['wait', 'after', 'id'],
      'Use --id <number> --wait --after <last seen revision> together.',
    );
  }

  return waitForChange(context, after);
}

async function waitForChange(context: SendContext, after: number) {
  const { path } = context;
  const stop = performance.now() + waitLimitMs;
  let deadline = stop;
  let last: AgentGameResponse | undefined;

  while (performance.now() < deadline) {
    const start = performance.now();
    const response = await readBefore(context, Math.ceil(deadline - start));
    if (!response) break;
    if (!response.ok || deliversPartyChat(response)) return response;

    const state = tradeState.safeParse(response.data.trade);
    if (!state.success) {
      throw new CliError('INVALID_RESPONSE', { operation: path });
    }

    if (state.data.revision !== after || state.data.action !== 'wait') {
      return response;
    }

    last = response;

    // Use the server's clock for expiry and include the elapsed request time.
    deadline = Math.min(
      deadline,
      start +
        Date.parse(state.data.expires_at) -
        Date.parse(response.server_time),
    );
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;

    const delay = Math.min(
      remaining,
      (response.next_poll_after_seconds ?? 5) * 1000,
    );

    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  if (!last) {
    throw new CliError('INVALID_RESPONSE', {
      operation: path,
      message:
        'No trade state received before the wait deadline. Read the trade again.',
    });
  }

  return endWait(last, deadline < stop);
}

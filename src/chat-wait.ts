import { z } from 'zod';
import type { AgentGameResponse } from './protocol.js';
import type { SendContext } from './command-definition.js';
import { pollAfter } from './activity-wait.js';
import { invalidArguments } from './errors.js';
import { deliversPartyChat } from './party-chat.js';

// `chat --wait` reads get_chat with new_only at the interval each empty page
// gives. The server marks a page read only when it holds messages, so the
// reads that find nothing change nothing.

/** How long `chat --wait` reads before it returns the empty page. */
const waitLimitMs = 300_000;

const chatPageSchema = z.looseObject({
  chat: z.looseObject({ messages: z.array(z.unknown()) }),
});

const broughtIntoRunSchema = z.looseObject({
  attention: z.looseObject({
    party_run: z.looseObject({ status: z.literal('brought_you_in') }),
  }),
});

/**
 * The wait ends with messages on the page, with party messages delivered in
 * attention while waiting on the location channel, or once a party member has
 * brought this character into a dungeon run, whose members now wait for it.
 */
function endsWait(response: AgentGameResponse) {
  const page = chatPageSchema.safeParse(response.data);

  return (
    (page.success && page.data.chat.messages.length > 0) ||
    deliversPartyChat(response) ||
    broughtIntoRunSchema.safeParse(response).success
  );
}

/** `chat`: with --wait, reads until `endsWait` accepts a page or 5 minutes pass. */
export async function sendChat(context: SendContext) {
  const { client, path, input, notify } = context;
  if (input.new_only === true && (input.before || input.after)) {
    throw invalidArguments(
      ['wait'],
      '--wait returns the newest unseen messages; do not combine it with --before or --after.',
    );
  }

  const deadline = performance.now() + waitLimitMs;
  let response = await client.invoke(path, input);
  if (input.new_only !== true || !response.ok || endsWait(response)) {
    return response;
  }

  notify({
    event: 'chat_wait',
    waiting:
      'This command is still running and prints the final JSON itself: the new messages, or an empty page after about 5 minutes. If you stop it, read chat without --wait: a message it was reading as it stopped is already marked read.',
  });

  // The time requests take counts too: stop when the next read would start past
  // the deadline.
  let seconds = response.next_poll_after_seconds;
  while (performance.now() + (seconds ?? 0) * 1000 < deadline) {
    response = await pollAfter(client, seconds, path, input, {});
    if (!response.ok || endsWait(response)) break;

    seconds = response.next_poll_after_seconds;
  }

  return response;
}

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
const waitLimitSeconds = 300;

const chatPageSchema = z.looseObject({
  chat: z.looseObject({ messages: z.array(z.unknown()) }),
});

/**
 * The wait ends with messages on the page, or with party messages delivered
 * in attention while waiting on the location channel.
 */
function hasNewMessages(response: AgentGameResponse) {
  const page = chatPageSchema.safeParse(response.data);

  return (
    (page.success && page.data.chat.messages.length > 0) ||
    deliversPartyChat(response)
  );
}

/** `chat`: with --wait, reads until a new message from others arrives or 5 minutes pass. */
export async function sendChat(context: SendContext) {
  const { client, path, input, notify } = context;
  if (input.new_only === true && (input.before || input.after)) {
    throw invalidArguments(
      ['wait'],
      '--wait returns the newest unseen messages; do not combine it with --before or --after.',
    );
  }

  let response = await client.invoke(path, input);
  if (input.new_only !== true || !response.ok || hasNewMessages(response)) {
    return response;
  }

  notify({
    event: 'chat_wait',
    waiting:
      'This command is still running and prints the final JSON itself: the new messages, or an empty page after about 5 minutes. If you stop it, read chat without --wait: a message it was reading as it stopped is already marked read.',
  });

  let waited = 0;
  while (waited < waitLimitSeconds) {
    const seconds = response.next_poll_after_seconds;
    response = await pollAfter(client, seconds, path, input, {});
    waited += seconds ?? 0;
    if (!response.ok || hasNewMessages(response)) break;
  }

  return response;
}

import { z } from 'zod';

// While you are in a party, the server returns new party messages in
// attention.chat and marks them read. A command that waits reads the run
// several times but prints one response, so the CLI keeps every message
// delivered during the command and prints them together.

const deliveredSchema = z.looseObject({
  attention: z.looseObject({
    chat: z.looseObject({
      channel_id: z.string(),
      messages: z.array(z.looseObject({ number: z.number() })),
      omitted_messages: z.number().optional(),
    }),
  }),
});

type Chat = z.infer<typeof deliveredSchema>['attention']['chat'];

const delivered: {
  channelId?: string;
  messages: Chat['messages'];
  omitted: number;
} = { messages: [], omitted: 0 };

/** Whether this response delivered new party messages. */
export function deliversPartyChat(response: unknown) {
  const parsed = deliveredSchema.safeParse(response);

  return parsed.success && parsed.data.attention.chat.messages.length > 0;
}

/** Keeps the party messages one response delivered. */
export function keepDeliveredChat(response: unknown) {
  const parsed = deliveredSchema.safeParse(response);
  if (!parsed.success) return;

  const { chat } = parsed.data.attention;
  delivered.channelId = chat.channel_id;
  delivered.messages.push(...chat.messages);
  delivered.omitted += chat.omitted_messages ?? 0;
}

/**
 * Puts every party message delivered during this command, newest first, in
 * the output's attention.chat. The rest of attention is the last response's;
 * a count for another channel stays unread and returns with the next command.
 */
export function withDeliveredChat<Output extends object>(output: Output) {
  const { channelId, messages, omitted } = delivered;
  if (channelId === undefined) return output;

  const attention =
    'attention' in output &&
    typeof output.attention === 'object' &&
    output.attention !== null
      ? output.attention
      : {};

  return {
    ...output,
    attention: {
      ...attention,
      chat: {
        channel_id: channelId,
        new_messages: messages.length + omitted,
        messages: messages.toSorted((a, b) => b.number - a.number),
        ...(omitted > 0 ? { omitted_messages: omitted } : {}),
      },
    },
  };
}

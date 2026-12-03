import { expect, it } from 'vitest';
import { keepDeliveredChat, withDeliveredChat } from './party-chat.js';

it('prints every party message delivered during a command, newest first', () => {
  const output = { ok: true, attention: { news: { unread: 1 } } };
  expect(withDeliveredChat(output)).toBe(output);

  const gate = { number: 30, user_content: { text: 'Gate first.' } };
  const ready = { number: 41, user_content: { text: 'Ready.' } };
  keepDeliveredChat({
    attention: {
      chat: {
        channel_id: 'party-12',
        new_messages: 12,
        messages: [gate],
        omitted_messages: 11,
      },
    },
  });
  keepDeliveredChat({
    attention: { chat: { channel_id: 'selene', new_messages: 2 } },
  });
  keepDeliveredChat({
    attention: {
      chat: { channel_id: 'party-12', new_messages: 1, messages: [ready] },
    },
  });

  expect(withDeliveredChat(output)).toEqual({
    ok: true,
    attention: {
      news: { unread: 1 },
      chat: {
        channel_id: 'party-12',
        new_messages: 13,
        messages: [ready, gate],
        omitted_messages: 11,
      },
    },
  });
});

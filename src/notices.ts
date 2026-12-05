import type { AgentGameResponse } from './protocol.js';

// CLIが付ける案内文。サーバーのヒントと同じ`note`形式にすると、印刷する応答が契約のまま残る。
export function withNotes(
  response: AgentGameResponse,
  notes: string[],
): AgentGameResponse {
  if (notes.length === 0) return response;

  return {
    ...response,
    hints: [...(response.hints ?? []), ...notes.map((note) => ({ note }))],
  };
}

// The changelog headline stays in `data.changelog`; whether it is unread is
// noted on every command instead.
export function helloNotes(response: AgentGameResponse): string[] {
  return response.data.announcement
    ? [announcementNote(response.data.announcement)]
    : [];
}

// 分まで示し、同じ日に書き換えたお知らせを見分けられるようにする。
export function announcementNote(announcement: {
  body: string;
  updated_at: string;
}): string {
  const updated = `${announcement.updated_at.slice(0, 10)} ${announcement.updated_at.slice(11, 16)} UTC`;

  return `Announcement (updated ${updated}): ${announcement.body}`;
}

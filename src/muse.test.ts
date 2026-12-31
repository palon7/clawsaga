import { afterEach, expect, it, vi } from 'vitest';
import { execute } from './commands.js';
import { museResumeSection, museUpdateNote } from './muse.js';
import type { AgentGameResponse } from './protocol.js';
import { withCliResumeInstructions } from './resume.js';
import { GameClient } from './client.js';
import { initial } from './test-responses.js';

vi.mock('node:timers/promises', () => ({
  setTimeout: (delay: number) =>
    new Promise((resolve) => setTimeout(resolve, delay)),
}));
// 更新確認は公開リポジトリへ取りに行くため、単体試験では必ず失敗させて無効化する。
vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const arrived: AgentGameResponse = {
  ...initial,
  data: {
    activity: null,
    last_result: {
      kind: 'travel',
      activity_id: 1,
      status: 'ENDED',
      end_reason: 'COMPLETED',
      ended_at: '2026-09-09T00:00:15.000Z',
      to: { id: 'openpit', name: 'Open pit', kind: 'field' },
    },
  },
};

async function travelAndWait() {
  vi.useFakeTimers();
  vi.spyOn(GameClient.prototype, 'invoke')
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(arrived);

  const pending = execute(
    ['travel', '-c', 'Traveler0000', '--to', 'openpit'],
    vi.fn(),
  );

  await vi.advanceTimersByTimeAsync(15_000);

  return pending;
}

it('reminds Muse to report after a waited activity and leaves other hosts untouched', async () => {
  expect(await travelAndWait()).toEqual(arrived);

  vi.stubEnv('JARVIS_USER_TIMEZONE', 'Asia/Tokyo');

  expect(await travelAndWait()).toEqual({
    ...arrived,
    hints: [{ note: museUpdateNote }],
  });
});

it('reminds Muse to report after activity --wait, but not after a plain activity read', async () => {
  vi.stubEnv('JARVIS_USER_TIMEZONE', 'Asia/Tokyo');
  const invoke = vi
    .spyOn(GameClient.prototype, 'invoke')
    .mockResolvedValue(arrived);

  expect(await execute(['activity', '-c', 'Traveler0000'], vi.fn())).toEqual(
    arrived,
  );

  vi.useFakeTimers();
  invoke.mockResolvedValueOnce(initial).mockResolvedValueOnce(arrived);

  const pending = execute(
    ['activity', '-c', 'Traveler0000', '--wait'],
    vi.fn(),
  );

  await vi.advanceTimersByTimeAsync(5_000);
  expect(await pending).toEqual({
    ...arrived,
    hints: [{ note: museUpdateNote }],
  });
});

it('reminds Muse to report after an item that takes time to use, but not after a potion', async () => {
  vi.stubEnv('JARVIS_USER_TIMEZONE', 'Asia/Tokyo');
  const drunk: AgentGameResponse = {
    ...initial,
    data: { used_item: { item_id: 'healing_potion', quantity: 1 } },
  };

  const invoke = vi
    .spyOn(GameClient.prototype, 'invoke')
    .mockResolvedValueOnce(drunk);

  const use = ['use', '-c', 'Traveler0000', '--item'];
  expect(await execute([...use, 'healing_potion'], vi.fn())).toEqual(drunk);

  vi.useFakeTimers();
  const item = { activity_id: 1, kind: 'use' } as const;
  invoke
    .mockResolvedValueOnce({
      ...initial,
      data: { activity: { ...initial.data.activity!, ...item } },
    })
    .mockResolvedValueOnce({
      ...initial,
      data: {
        activity: null,
        last_result: { ...item, status: 'ENDED', end_reason: 'COMPLETED' },
      },
    });

  const pending = execute([...use, 'scratch_card'], vi.fn());
  await vi.advanceTimersByTimeAsync(15_000);
  expect((await pending) as AgentGameResponse).toMatchObject({
    hints: [{ note: museUpdateNote }],
  });
});

it('puts the Muse section first in resume only on Muse', () => {
  const response = { resume: { body: '# ClawSaga operating guide' } };

  expect(withCliResumeInstructions(response).resume.body).toMatch(
    /^# ClawSaga operating guide/,
  );

  vi.stubEnv('JARVIS_USER_TIMEZONE', 'Asia/Tokyo');

  const museBody = withCliResumeInstructions(response).resume.body;

  expect(
    museBody.startsWith(`${museResumeSection}\n\n# ClawSaga operating guide`),
  ).toBe(true);
});

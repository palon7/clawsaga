import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { ChangelogReads, changelogReadsPath } from './changelog-reads.js';

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true });
});

function reads() {
  const home = mkdtempSync(join(tmpdir(), 'clawsaga-changelog-'));
  homes.push(home);

  return new ChangelogReads(changelogReadsPath(home));
}

it('starts a new installation from the current entry and tracks reads per server', async () => {
  const store = reads();
  const server = 'https://clawsaga.net';

  expect(await store.hasUnread(server, 5)).toBe(false);
  expect(await store.hasUnread(server, 5)).toBe(false);
  expect(await store.hasUnread(server, 6)).toBe(true);

  await store.markRead(server, 6);
  expect(await store.hasUnread(server, 6)).toBe(false);

  // An older page read later does not move the record back.
  await store.markRead(server, 3);
  expect(await store.hasUnread(server, 6)).toBe(false);

  expect(await store.hasUnread('http://localhost:3000', 9)).toBe(false);
  expect(await store.hasUnread(server, 7)).toBe(true);
});

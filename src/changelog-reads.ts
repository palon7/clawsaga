import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const readsSchema = z.record(z.string(), z.number());

const unreadChangelogNote =
  'The game server has updates you have not read. Read them with `changelog`.';

// The command has already run, so failing to read or save the record only
// drops the notice and never turns its result into a failure.
export async function unreadChangelogNotes(
  latest: { origin: string; id: number } | undefined,
): Promise<string[]> {
  if (!latest) return [];

  const unread = await new ChangelogReads()
    .hasUnread(latest.origin, latest.id)
    .catch(() => false);

  return unread ? [unreadChangelogNote] : [];
}

// The CLI passes changelog entries through as served; only their ids are read
// here, newest first.
const readEntriesSchema = z.object({
  changelog: z.object({ entries: z.array(z.object({ id: z.number() })) }),
});

/**
 * Records the newest entry of a changelog response just printed. Failing to
 * save leaves the unread notice showing.
 */
export async function recordChangelogRead(origin: string, response: unknown) {
  const parsed = readEntriesSchema.safeParse(response);
  const newest = parsed.success ? parsed.data.changelog.entries[0] : undefined;
  if (!newest) return;

  await new ChangelogReads().markRead(origin, newest.id).catch(() => undefined);
}

export function changelogReadsPath(home = homedir()) {
  return join(home, '.clawsaga', 'changelog-reads.json');
}

/**
 * The newest changelog entry read on this machine, by game server origin. The
 * record is per machine, not per character: an agent on another machine has
 * not read the changelog just because this one has.
 */
export class ChangelogReads {
  constructor(private readonly path = changelogReadsPath()) {}

  /**
   * Whether the server's newest entry is newer than the last one read. The
   * first check against a server records its newest entry as read, because a
   * new installation starts from the current rules.
   */
  async hasUnread(origin: string, latest: number): Promise<boolean> {
    const reads = await this.read();
    const lastRead = reads[origin];
    if (lastRead === undefined) {
      await this.write({ ...reads, [origin]: latest });

      return false;
    }

    return latest > lastRead;
  }

  async markRead(origin: string, id: number) {
    const reads = await this.read();
    if ((reads[origin] ?? 0) >= id) return;

    await this.write({ ...reads, [origin]: id });
  }

  private async read(): Promise<Record<string, number>> {
    try {
      return readsSchema.parse(JSON.parse(await readFile(this.path, 'utf8')));
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return {};
      }

      throw error;
    }
  }

  // Replaced by rename, so a concurrent command never reads a partial file.
  private async write(reads: Record<string, number>) {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(reads));
    await rename(temporary, this.path);
  }
}

import { z } from 'zod';
import type { AgentGameResponse } from './protocol.js';
import type { SendContext } from './command-definition.js';
import { notSent, pollAfter } from './activity-wait.js';
import { splitList } from './command-input.js';
import { CliError, invalidArguments } from './errors.js';
import type { DungeonRouteSummary } from './hints.js';
import { deliversPartyChat } from './party-chat.js';
import { combatIdSchema } from './protocol/combat.js';

// The server has no operation that waits. The CLI waits by reading the run
// with get_dungeon at the interval each response gives, so a run continues on
// the server even when the CLI is killed.

const statusPath = 'character/dungeon';

// The fields the CLI reads to decide when a wait ends. Everything else passes
// through untouched.
const dungeonDataSchema = z.looseObject({
  dungeon: z
    .looseObject({
      run: z.looseObject({
        number: z.number(),
        room: z.string(),
        step: z.number(),
        phase: z.string(),
        can_advance: z.literal(true).optional(),
        seconds_until_anyone_can_advance: z.number().optional(),
        party_members_not_in_run: z.number().optional(),
        battle: z.looseObject({ attempt: z.number() }).optional(),
      }),
      members: z.array(
        z.looseObject({
          leader: z.literal(true).optional(),
          you: z.literal(true).optional(),
        }),
      ),
      last_encounter: z
        .looseObject({
          room: z.string(),
          attempt: z.number(),
          result: z.string(),
          knocked_out: z.array(z.unknown()).optional(),
        })
        .optional(),
    })
    .optional(),
  last_dungeon_run: z.looseObject({ result: z.string() }).optional(),
});

type DungeonData = z.infer<typeof dungeonDataSchema>;
type RunState = NonNullable<DungeonData['dungeon']>;

function dungeonData(response: AgentGameResponse) {
  const parsed = dungeonDataSchema.safeParse(response.data);
  if (!parsed.success) {
    throw new CliError('INVALID_RESPONSE', {
      reason: 'unexpected_dungeon_response',
    });
  }

  return parsed.data;
}

/** The run you are in; undefined when the run has ended or you are not in one. */
function runOf(response: AgentGameResponse) {
  return dungeonData(response).dungeon;
}

/** The get_dungeon body that reads the same character in the same language. */
function statusInput(input: Record<string, unknown>) {
  return {
    character_id: input.character_id,
    ...(input.locale === undefined ? {} : { locale: input.locale }),
  };
}

// A wait that a party message ends prints the message itself; a battle wait
// keeps reading past them, so a kill loses what it had read.
const waitingNotes = {
  run: 'This command is still running and prints the final JSON itself; a party message that arrives ends the wait and is printed. Wait for it to exit; do not poll dungeon status or sleep meanwhile. If you stop it, read chat without --wait: a message it was reading as it stopped is already marked read.',
  battle:
    'This command is still running and prints the final JSON itself. Wait for it to exit; do not poll dungeon status or sleep meanwhile. If it is killed, read dungeon status, then chat without --wait: party messages that arrived during the battle are already marked read and were not printed.',
};

type WaitKind = keyof typeof waitingNotes;

function waitNote(kind: WaitKind, runNumber: number, step: number) {
  return {
    event: 'dungeon_wait',
    waiting: waitingNotes[kind],
    run_number: runNumber,
    step,
  };
}

/**
 * Reads the run until `settled` accepts it with the response that read it, the
 * run ends or a read fails, and returns that response. A party member can bring
 * this character into a new run between two reads, which also ends the wait. `from` is returned at
 * once when it already settles.
 */
async function waitForRun(
  { client, input, notify }: SendContext,
  from: AgentGameResponse,
  kind: WaitKind,
  settled: (
    now: RunState,
    start: RunState,
    response: AgentGameResponse,
  ) => boolean,
  readInput: Record<string, unknown> = statusInput(input),
) {
  const start = runOf(from);
  if (!from.ok || !start || settled(start, start, from)) return from;

  notify(waitNote(kind, start.run.number, start.run.step));
  let response = from;
  let now: RunState | undefined;
  do {
    response = await pollAfter(
      client,
      response.next_poll_after_seconds,
      statusPath,
      readInput,
      { run_number: start.run.number },
    );

    now = runOf(response);
  } while (
    response.ok &&
    now?.run.number === start.run.number &&
    !settled(now, start, response)
  );

  return response;
}

/**
 * The run changed since the wait began. While the leader waits for party
 * members to join, becoming able to advance does not end the wait.
 */
function runChanged(now: RunState, start: RunState) {
  const advanceChanged =
    now.run.can_advance !== start.run.can_advance && !leaderAwaitsJoiners(now);

  return (
    now.run.step !== start.run.step ||
    now.run.phase !== start.run.phase ||
    advanceChanged ||
    now.members.length !== start.members.length
  );
}

function leadsAndCanAdvance(now: RunState) {
  return (
    now.run.can_advance === true &&
    now.members.some((member) => member.you && member.leader)
  );
}

/**
 * The leader can advance, but the party has not moved yet, members of it have
 * yet to join and the time until anyone can advance has not run out. After the
 * first move the leader no longer waits: a member who stayed out would hold up
 * every preparation.
 */
function leaderAwaitsJoiners(now: RunState) {
  return (
    leadsAndCanAdvance(now) &&
    now.run.step === 0 &&
    (now.run.party_members_not_in_run ?? 0) > 0 &&
    now.run.seconds_until_anyone_can_advance !== undefined
  );
}

/**
 * The leader who can advance: every other member is ready, so the run waits
 * for the leader. A member can also advance once the leader is ready too,
 * unless the way forks, or once the preparation runs long, but the leader can
 * still move the run then, so the member keeps waiting. While members of the
 * party have yet to join, the leader's wait goes on for them until anyone can
 * advance.
 */
function runWaitsForYou(now: RunState) {
  return leadsAndCanAdvance(now) && !leaderAwaitsJoiners(now);
}

/**
 * `dungeon status`: with --wait, reads until the run changes, a party message
 * arrives or the run ends, and returns at once when the run waits for you.
 */
export async function sendDungeonStatus(context: SendContext) {
  const read = await context.client.invoke(context.path, context.input);
  if (context.values.wait !== true) return read;

  return waitForRun(
    context,
    read,
    'run',
    (now, start, response) =>
      runWaitsForYou(now) ||
      runChanged(now, start) ||
      deliversPartyChat(response),
    context.input,
  );
}

/**
 * `dungeon enter` and `dungeon ready`: with --wait, reads until you can
 * advance, the party is preparing again after the step it was at, a party
 * message arrives or the run ends. A leader with party members yet to join
 * waits for them as `dungeon status` does.
 */
export async function sendAndAwaitPreparation(context: SendContext) {
  const sent = await context.client.invoke(context.path, context.input);
  if (context.values.wait !== true) return sent;

  return waitForRun(
    context,
    sent,
    'run',
    (now, start, response) =>
      (now.run.can_advance === true && !leaderAwaitsJoiners(now)) ||
      (now.run.phase === 'preparing' && now.run.step > start.run.step) ||
      deliversPartyChat(response),
  );
}

/**
 * `dungeon advance`: moves one room, or each room of a comma-separated --to in
 * turn. Into a battle it waits for the battle to end unless --no-wait.
 */
export async function sendDungeonAdvance(context: SendContext) {
  const rooms = splitList('to', String(context.input.to));
  if (!rooms.every((room) => combatIdSchema.safeParse(room).success)) {
    throw invalidArguments(['to'], '--to takes room IDs separated by commas.');
  }

  if (rooms.length < 2) return advanceOneRoom(context);

  if (context.values.wait === false) {
    throw invalidArguments(
      ['to'],
      '--no-wait moves one room; give one room with --to or omit --no-wait.',
    );
  }

  return advanceRoute(context, rooms);
}

async function advanceOneRoom(context: SendContext) {
  const sent = await context.client.invoke(context.path, context.input);
  if (context.values.wait === false) return sent;

  return battleResult(context, sent);
}

/** After a move into a battle, reads until the battle ends or the run does. */
function battleResult(context: SendContext, sent: AgentGameResponse) {
  if (runOf(sent)?.run.phase !== 'fighting') return Promise.resolve(sent);

  return waitForRun(
    context,
    sent,
    'battle',
    (now, start) => now.run.step > start.run.step,
  );
}

/** How one move of a route ended. */
function roomOutcome(sent: AgentGameResponse, result: AgentGameResponse) {
  const now = runOf(result);
  if (!now) {
    const cleared = dungeonData(result).last_dungeon_run?.result === 'cleared';

    return cleared ? 'run_cleared' : 'run_ended';
  }

  // A rest room has no battle, so last_encounter is still an earlier room's.
  const started = runOf(sent)?.run;
  if (started?.phase !== 'fighting') return 'moved';

  // A late read can find a later battle instead, such as another member's new
  // try at the room this move wiped in. Only the battle this move started can
  // let the route go on.
  const encounter = now.last_encounter;
  const isStartedBattle =
    now.run.number === started.number &&
    encounter?.room === started.room &&
    encounter.attempt === started.battle?.attempt;

  if (!isStartedBattle) return 'unknown';
  if (encounter.result !== 'cleared') return 'wiped';

  return encounter.knocked_out?.length ? 'knocked_out' : 'moved';
}

/**
 * Moves through each room in turn. The next room is sent only after the
 * previous move ended with the party preparing, its battle won and nobody
 * knocked out; any other result ends the route with that move's response.
 */
async function advanceRoute(context: SendContext, rooms: readonly string[]) {
  const reached: string[] = [];
  let { step } = context.input;

  const summary = (stoppedReason: string): DungeonRouteSummary => ({
    requested_rooms: [...rooms],
    reached_rooms: [...reached],
    stopped_reason: stoppedReason,
  });

  const incomplete = (response: AgentGameResponse, stoppedReason: string) => ({
    ...response,
    ok: false as const,
    error: { message: 'The party stopped before reaching every room in --to.' },
    repetition: summary(stoppedReason),
  });

  const finalResponseOfRoom = async (to: string) => {
    const sent = await context.client.invoke(context.path, {
      ...context.input,
      to,
      step,
    });

    if (!sent.ok) return { ...sent, repetition: summary('start_rejected') };

    // The move was accepted; a failed read leaves its battle unconfirmed.
    const result = await battleResult(context, sent);
    if (!result.ok) return { ...result, repetition: summary('unknown') };

    const outcome = roomOutcome(sent, result);
    if (
      outcome !== 'wiped' &&
      outcome !== 'run_ended' &&
      outcome !== 'unknown'
    ) {
      reached.push(to);
    }

    if (reached.length === rooms.length) {
      return { ...result, repetition: summary('route_completed') };
    }

    if (outcome !== 'moved') {
      return incomplete(
        result,
        outcome === 'run_cleared' ? 'run_ended' : outcome,
      );
    }

    step = runOf(result)?.run.step;

    return undefined;
  };

  for (const to of rooms) {
    try {
      const final = await finalResponseOfRoom(to);
      if (final) return final;
    } catch (error) {
      if (error instanceof CliError) {
        throw new CliError(error.code, {
          ...error.detail,
          repetition: summary(notSent(error) ? 'start_rejected' : 'unknown'),
        });
      }

      throw error;
    }
  }

  throw new CliError('INVALID_ARGUMENTS', { fields: ['to'] });
}

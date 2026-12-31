import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AgentGameResponse, AgentRunningActivity } from './protocol.js';
import type { GameClient } from './client.js';
import type { SendContext } from './command-definition.js';
import { CliError, invalidArguments } from './errors.js';
import type { RepetitionSummary } from './hints.js';

/** The global options an activity read repeats. */
type ActivityValues = {
  character: string | undefined;
  locale?: 'ja' | 'en' | undefined;
};

/**
 * Whether the failure happened before the game request was sent, so the start
 * cannot have taken effect.
 */
export function notSent(error: CliError) {
  return error.detail.outcome === 'not_sent';
}

// 受付診断。ホストがCLIを終了させても、この行から活動を再開せず回収できる。
function acceptedActivityNote(
  activity: AgentRunningActivity,
  nextPollAfterSeconds: number | undefined,
  requestId?: string,
) {
  return {
    event: 'activity_accepted',
    waiting:
      'This command is still running and prints the final JSON itself. Read the activity only if this command was killed.',
    activity_id: activity.activity_id,
    kind: activity.kind,
    started_at: activity.started_at,
    completes_at: activity.completes_at,
    arrives_at: activity.arrives_at,
    time_limit_at: activity.time_limit_at,
    next_poll_after_seconds: nextPollAfterSeconds,
    request_id: requestId,
  };
}

// The server gives hints about how a lot was started (such as unused fine
// materials) only on the start response, so keep them on the final one.
function withStartHints(
  started: AgentGameResponse,
  completed: AgentGameResponse,
): AgentGameResponse {
  if (!started.hints?.length) return completed;

  return {
    ...completed,
    hints: [...started.hints, ...(completed.hints ?? [])],
  };
}

export async function repeatActivity(
  client: GameClient,
  path: string,
  input: Record<string, unknown>,
  values: ActivityValues,
  count: number,
  options?: {
    requestIdPerLot?: boolean;
    notify?: (value: unknown) => void;
    /** The response that already started the first attempt. */
    firstStarted?: AgentGameResponse;
  },
) {
  let confirmed = 0;
  let prizeGold: number | undefined;
  let lastRequestId: string | undefined;
  let alreadyStarted = options?.firstStarted;
  const produced: Record<string, number> = {};

  const addPrize = (gold: number | undefined) => {
    if (gold !== undefined) prizeGold = (prizeGold ?? 0) + gold;
  };

  const summary = (stoppedReason: string): RepetitionSummary => ({
    requested_count: count,
    completed_count: confirmed,
    produced: { ...produced },
    ...(prizeGold === undefined ? {} : { prize_gold: prizeGold }),
    stopped_reason: stoppedReason,
  });

  const incomplete = (response: AgentGameResponse, stoppedReason: string) => ({
    ...response,
    ok: false as const,
    error: {
      message: 'The repetition ended before all requested attempts completed.',
      ...(lastRequestId === undefined ? {} : { request_id: lastRequestId }),
    },
    repetition: summary(stoppedReason),
  });

  const finalResponseOfLot = async (
    lotInput: Record<string, unknown>,
    requestId: string | undefined,
  ) => {
    const started = alreadyStarted ?? (await client.invoke(path, lotInput));
    alreadyStarted = undefined;
    if (!started.ok) {
      return { ...started, repetition: summary('start_rejected') };
    }

    // A replayed request whose accepted activity already ended answers with
    // its stored result, even while a newer activity is running.
    const completed = started.data.last_result
      ? started
      : withStartHints(
          started,
          await waitForActivity(
            client,
            values,
            started,
            options?.notify,
            requestId,
          ),
        );

    if (!completed.ok) {
      return { ...completed, repetition: summary('activity_failed') };
    }

    const result = endedAttempt(completed);
    // A scratch card stopped early still pays its prize.
    addPrize(result.prize_gold);
    if (result.end_reason !== 'COMPLETED') {
      return incomplete(completed, 'activity_stopped');
    }

    confirmed += 1;
    for (const item of [producedBy(result), ...(result.found_items ?? [])]) {
      if (item) {
        produced[item.item_id] = (produced[item.item_id] ?? 0) + item.quantity;
      }
    }

    if (result.ambush) {
      return confirmed === count
        ? { ...completed, repetition: summary('ambush') }
        : incomplete(completed, 'ambush');
    }

    if (confirmed === count) {
      return { ...completed, repetition: summary('count_reached') };
    }

    return undefined;
  };

  while (confirmed < count) {
    // Craft lots are separate requests. The input carries the first lot's ID
    // (from --request or generated); later lots get a new one.
    const firstRequestId =
      typeof input.request_id === 'string' ? input.request_id : undefined;

    const requestId =
      options?.requestIdPerLot && confirmed > 0 ? randomUUID() : firstRequestId;

    lastRequestId = requestId;
    const lotInput =
      requestId === undefined ? input : { ...input, request_id: requestId };

    try {
      const final = await finalResponseOfLot(lotInput, requestId);
      if (final) return final;
    } catch (error) {
      if (error instanceof CliError) {
        throw new CliError(error.code, {
          ...error.detail,
          ...(requestId === undefined ? {} : { request_id: requestId }),
          // 送信前の失敗は開始していないため、成果があった可能性を主張しない。
          repetition: summary(notSent(error) ? 'start_rejected' : 'unknown'),
        });
      }

      throw error;
    }
  }

  throw new CliError('INVALID_ARGUMENTS', { fields: ['count'] });
}

/**
 * Sends `use`. Potions, food and oils take effect at once, and one request uses
 * up to `--count` of them. An item that takes time to use starts an activity
 * and is used one per request, so it is repeated like gather.
 */
export async function sendUse({
  client,
  path,
  input,
  values,
  notify,
}: SendContext) {
  const response = await client.invoke(path, input);
  const startsActivity = response.ok && response.data.activity?.kind === 'use';
  if (!startsActivity || values.wait === false) return response;

  return repeatActivity(
    client,
    path,
    input,
    { character: values.character, locale: values.contentLanguage },
    typeof input.count === 'number' ? input.count : 1,
    { notify, firstStarted: response },
  );
}

// A completed gather or craft always produces its output. A completed fishing
// cast may catch nothing, and a used item reports its result in its own fields.
function producedBy(result: ReturnType<typeof endedAttempt>) {
  if (result.kind === 'use') return undefined;
  if (result.kind === 'fish') return result.catch;

  if (!result.output) {
    throw new CliError('INVALID_RESPONSE', {
      reason: 'unexpected_production_result',
    });
  }

  return result.output;
}

const repeatedKinds = ['gather', 'craft', 'fish', 'use'];

function endedAttempt(response: AgentGameResponse) {
  const result = response.data.last_result;
  if (
    !result ||
    !repeatedKinds.includes(result.kind) ||
    result.status !== 'ENDED'
  ) {
    throw new CliError('INVALID_RESPONSE', {
      reason: 'unexpected_production_result',
    });
  }

  return result;
}

export async function waitForActivity(
  client: GameClient,
  values: ActivityValues,
  initial: AgentGameResponse,
  notify?: (value: unknown) => void,
  requestId?: string,
) {
  let result = initial;
  const activity = result.ok ? result.data.activity : undefined;
  if (!activity) {
    throw new CliError('INVALID_RESPONSE', { reason: 'missing_activity_id' });
  }

  const activityId = activity.activity_id;
  const waitingFor = {
    activity_id: activityId,
    remaining_locations: activity.remaining_locations,
  };

  notify?.(
    acceptedActivityNote(activity, result.next_poll_after_seconds, requestId),
  );

  while (result.data.activity?.activity_id === activityId) {
    result = await pollAfter(
      client,
      result.next_poll_after_seconds,
      'character/activity',
      activityRead(values, activityId),
      waitingFor,
    );

    if (!result.ok) return result;
  }

  const lastResult = result.data.last_result;
  if (!lastResult || lastResult.activity_id !== activityId) {
    throw new CliError('INVALID_RESPONSE', {
      reason: 'activity_id_mismatch',
      activity_id: activityId,
    });
  }

  return result;
}

function activityRead(values: ActivityValues, activityId: number) {
  return {
    character_id: values.character,
    activity_id: activityId,
    ...(values.locale ? { locale: values.locale } : {}),
  };
}

/**
 * Waits for an activity from its start or a later read. A walk has one
 * activity per segment. Follow the remaining segments to the end of the walk.
 */
export async function waitForActivityOrRoute(
  client: GameClient,
  values: ActivityValues,
  started: AgentGameResponse,
  notify: (value: unknown) => void,
): Promise<AgentGameResponse> {
  const laterSegments = started.data.activity?.remaining_locations?.length ?? 0;
  let response = await waitForActivity(client, values, started, notify);
  if (laterSegments === 0) return response;

  for (let left = laterSegments; left > 0; left -= 1) {
    const result = arrivalOnRoute(response);
    if (!result) break;

    // Only the final response reaches stdout, so each earlier arrival reports
    // what it brought, such as quest progress, here.
    notify({ event: 'activity_result', last_result: result });
    response = await nextSegment(
      client,
      values,
      response,
      result.activity_id + 1,
      notify,
    );
  }

  if (!response.ok || arrivalOnRoute(response)) return response;

  const reason = response.data.last_result?.route_stopped
    ? ' data.last_result.route_stopped gives the reason and the locations left.'
    : '';

  return {
    ...response,
    ok: false,
    error: { message: `The walk ended before its last location.${reason}` },
  };
}

/** The segment's result when it arrived and nothing ended the walk there. */
function arrivalOnRoute(response: AgentGameResponse) {
  const result = response.data.last_result;

  return result?.end_reason === 'COMPLETED' && !result.route_stopped
    ? result
    : undefined;
}

// The server started this segment when the one before it arrived, with the next
// activity ID.
async function nextSegment(
  client: GameClient,
  values: ActivityValues,
  arrived: AgentGameResponse,
  activityId: number,
  notify: (value: unknown) => void,
) {
  if (arrived.data.activity?.activity_id === activityId) {
    return waitForActivity(client, values, arrived, notify);
  }

  // The arrival was read late, after this segment had ended as well. The walk
  // may have ended on a later one, so a failure here names no segment.
  return readAccepted(
    client,
    'character/activity',
    activityRead(values, activityId),
    {},
  );
}

/**
 * With --wait, follow a running activity. An explicit activity ID selects
 * just that activity, even when it is one segment of a longer walk.
 */
export async function sendActivityRead({
  client,
  path,
  input,
  values,
  notify,
}: SendContext) {
  const read = await client.invoke(path, input);
  const running = read.ok ? read.data.activity : undefined;
  if (values.wait !== true || !running) return read;
  // With -a for an ended activity, the read still shows the one running now.
  const readsAnother =
    input.activity_id !== undefined &&
    input.activity_id !== running.activity_id;

  // A dungeon run has no poll interval here; dungeon status --wait follows it.
  const isDungeonRun = running.kind === 'dungeon';

  if (readsAnother || isDungeonRun) return read;

  const wait =
    input.activity_id === undefined ? waitForActivityOrRoute : waitForActivity;

  return wait(
    client,
    { character: values.character, locale: values.contentLanguage },
    read,
    notify,
  );
}

/**
 * Sleeps for the interval the server gave, then sends `input` to `path`.
 * `context` names what the caller was waiting for.
 */
export async function pollAfter(
  client: GameClient,
  seconds: number | undefined,
  path: string,
  input: Record<string, unknown>,
  context: Record<string, unknown>,
) {
  if (!seconds) {
    throw new CliError('INVALID_RESPONSE', {
      reason: 'missing_poll_interval',
      ...context,
    });
  }

  await sleep(seconds * 1000);

  return readAccepted(client, path, input, context);
}

// The earlier request was accepted, so a failure here leaves the outcome
// unknown.
async function readAccepted(
  client: GameClient,
  path: string,
  input: Record<string, unknown>,
  context: Record<string, unknown>,
) {
  try {
    return await client.invoke(path, input);
  } catch (error) {
    if (error instanceof CliError) {
      throw new CliError(error.code, {
        ...error.detail,
        ...context,
        outcome: 'unknown',
      });
    }

    throw error;
  }
}

/** Reads `--until` of `wait` as epoch milliseconds. */
function parseUntil(until: string | undefined) {
  // Without Z or an offset, Date.parse reads the time in this machine's zone.
  const at = /(Z|[+-]\d\d:\d\d)$/i.test(until ?? '')
    ? Date.parse(until ?? '')
    : Number.NaN;

  if (Number.isNaN(at)) {
    throw invalidArguments(
      ['until'],
      "'--until' must be an ISO 8601 time with Z or an offset, such as 2026-11-23T12:24:00Z.",
    );
  }

  return at;
}

/** Sleeps until `at`; a time already past returns at once. */
async function sleepUntil(at: number) {
  // Node caps one timer at about 24.8 days, so a longer wait sleeps in parts.
  for (let left = at - Date.now(); left > 0; left = at - Date.now()) {
    await sleep(Math.min(left, 2 ** 31 - 1));
  }
}

/**
 * Sends the request of `wait` once before sleeping, so that a refusal such as
 * travelling returns now instead of after the wait. It sleeps anyway when the
 * walk is known to end by then.
 */
export async function sleepUnlessRefused(
  client: GameClient,
  path: string,
  input: Record<string, unknown>,
  untilOption: string | undefined,
) {
  const until = parseUntil(untilOption);
  if (until <= Date.now()) return undefined;

  const response = await client.invoke(path, input);
  if (!response.ok && !(await arrivesBy(client, input, until))) return response;

  await sleepUntil(until);

  return undefined;
}

async function arrivesBy(
  client: GameClient,
  input: Record<string, unknown>,
  until: number,
) {
  const { data } = await client.invoke('character/activity', input);
  const activity = data.activity;
  if (activity?.kind !== 'travel') return false;

  // arrives_at is the end of the current segment only. An older server gives no
  // final arrival, so a walk with locations left is not known to end in time.
  const arrivesAt = activity.remaining_locations?.length
    ? activity.route_arrives_at
    : activity.arrives_at;

  return arrivesAt !== undefined && Date.parse(arrivesAt) <= until;
}

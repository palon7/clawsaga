import type {
  AgentGameResponse,
  AgentHint,
  AgentRunningActivity,
} from './protocol.js';
import { commandByOperation } from './response-data-keys.generated.js';

// The server decides which suggestion a result earns; the CLI renders it with
// its own command names and flags. Rendered text keeps the contract's note
// form so the printed response still validates against the shared schema.
const argumentFlags: Record<
  string,
  (args: Record<string, string>) => string[]
> = {
  hello: () => [],
  get_activity: (args) => [`-a ${args.activity_id}`],
  equip_item: (args) => [`--instance ${args.instance_id}`],
  claim_quest: (args) => [`--quest ${args.quest_number}`],
  get_operator_messages: () => [],
  get_notices: () => [],
  get_trade: () => [],
  collect_clan_craft: () => [],
  craft: (args) => [
    `--recipe ${args.recipe_id}`,
    `--max-fee-per-lot ${args.max_fee_per_lot}`,
  ],
  sleep: (args) => [`--max-price ${args.max_price}`],
  stay_at_inn: (args) => [`--max-price ${args.max_price}`],
  register_at_infirmary: (args) => [`--max-price ${args.max_price}`],
  eat_set_meal: (args) => [
    `--slot ${args.slot}`,
    `--max-price ${args.max_price}`,
  ],
  deliver_clan_request: (args) => [
    `--request ${args.request_number}`,
    args.quantity === undefined
      ? `--instance ${args.instance_ids}`
      : `--quantity ${args.quantity}`,
  ],
};

function renderHint(hint: AgentHint, character?: string): string {
  if (hint.note !== undefined) return hint.note;
  const name = hint.operation && commandByOperation[hint.operation];
  if (!name) return 'Run `clawsaga update` to get the commands for this hint.';

  const flags = hint.operation && argumentFlags[hint.operation];
  if (!flags || !hint.arguments) {
    return `Run \`${name} --help\` for command usage.`;
  }

  const parts = [name, ...flags(hint.arguments)];
  const target = hint.arguments.character_id ?? character;
  if (target) parts.push('-c', target);

  return `Run \`${parts.join(' ')}\`.`;
}

/**
 * The repetition summary the CLI adds to its own result. It is not part of the
 * server protocol.
 */
export type RepetitionSummary = {
  requested_count: number;
  completed_count: number;
  produced: Record<string, number>;
  /** The scratch card prizes added up; only when scratch cards were used. */
  prize_gold?: number;
  stopped_reason: string;
};

/** The summary `dungeon advance` adds when `--to` lists several rooms. */
export type DungeonRouteSummary = {
  requested_rooms: string[];
  reached_rooms: string[];
  stopped_reason: string;
};

type AnySummary = RepetitionSummary | DungeonRouteSummary;

function activityCommand(activityId: number | undefined, character?: string) {
  const id = activityId === undefined ? '' : ` -a ${activityId}`;

  return `activity${id}${character ? ` -c ${character}` : ''}`;
}

function repetitionOf(response: AgentGameResponse): AnySummary | undefined {
  return (response as { repetition?: AnySummary }).repetition;
}

// A failed read leaves the attempt in progress unconfirmed, so the confirmed
// count must not read as if the stopped one did nothing.
function stoppedEarlyNote(repetition: AnySummary) {
  // error.message already says the party stopped, and the rooms it reached
  // are in the summary.
  if ('requested_rooms' in repetition) return undefined;

  if (repetition.completed_count >= repetition.requested_count) {
    return undefined;
  }

  const unconfirmed =
    repetition.stopped_reason === 'activity_failed'
      ? ' The last attempt may also have succeeded. Check your current or latest activity before continuing.'
      : '';

  return `Stopped with ${repetition.completed_count} of ${repetition.requested_count} attempts completed. You keep their results.${unconfirmed}`;
}

function ambushNotes(
  response: AgentGameResponse,
  character: string | undefined,
): { notes: string[]; supersededActivityId?: number } {
  const notes: string[] = [];
  const lastResult = response.data.last_result;
  const activity: AgentRunningActivity | undefined =
    response.data.activity ?? undefined;

  const ambush = lastResult?.ambush;
  if (!lastResult || !ambush) return { notes };

  // The server always suggests reading the ambush combat. Phrase the read
  // here instead, so it only appears when that combat is not already the
  // response's current activity.
  const ambushIsCurrentActivity =
    activity?.kind === 'combat' && activity.activity_id === ambush.activity_id;

  if (ambushIsCurrentActivity) {
    notes.push(
      `The ${lastResult.kind} activity is complete. Continue the ambush battle or retreat.`,
    );
  } else {
    notes.push(
      `The ${lastResult.kind} activity is complete. Read the ambush battle report with \`${activityCommand(ambush.activity_id, character)}\` if you have not seen it.`,
    );
    if (activity) {
      notes.push(
        `Your ${activity.kind} activity (${activity.activity_id}) is now in progress.`,
      );
    }
  }

  return { notes, supersededActivityId: ambush.activity_id };
}

// The server keeps deciding the ordinary operation hints.
function stateNotes(
  response: AgentGameResponse,
  character: string | undefined,
  wait: boolean,
) {
  const { notes, supersededActivityId } = ambushNotes(response, character);
  const lastResult = response.data.last_result;
  const activity: AgentRunningActivity | undefined =
    response.data.activity ?? undefined;

  const repetition = repetitionOf(response);
  const stopped = repetition && stoppedEarlyNote(repetition);

  if (stopped) {
    notes.push(stopped);
  } else if (!wait && response.ok) {
    if (lastResult) {
      notes.push(
        `This ${lastResult.kind} activity has already finished. No new activity was started.`,
      );
    } else if (activity?.remaining_locations?.length) {
      const command = activityCommand(undefined, character);
      notes.push(
        `Your walk continues automatically. Check the current segment with \`${command}\` or wait for the rest of the route with \`${command} --wait\`.`,
      );
    } else if (activity) {
      notes.push(
        `Your ${activity.kind} activity is in progress. Check it with \`${activityCommand(activity.activity_id, character)}\`.`,
      );
    }
  }

  return { notes, supersededActivityId };
}

function supersededAmbushHint(hint: AgentHint, activityId: number) {
  return (
    hint.operation === 'get_activity' &&
    hint.arguments?.activity_id === String(activityId)
  );
}

export function withRenderedHints(
  response: AgentGameResponse,
  character?: string,
  options: { wait?: boolean } = {},
): AgentGameResponse {
  const { hints, ...rest } = response;
  const { notes, supersededActivityId } = stateNotes(
    response,
    character,
    options.wait !== false,
  );

  const rendered = (hints ?? [])
    .filter(
      (hint) =>
        supersededActivityId === undefined ||
        !supersededAmbushHint(hint, supersededActivityId),
    )
    .map((hint) => ({ note: renderHint(hint, character) }));

  if (rendered.length === 0 && notes.length === 0) return rest;

  return {
    ...rest,
    hints: [...rendered, ...notes.map((note) => ({ note }))],
  };
}

export type RecoveryContext = {
  character?: string | undefined;
  /** The invoked command starts a main activity. */
  activity: boolean;
  /** The invoked command starts a craft. */
  craft: boolean;
  /** The invoked command uses or discards items and has no request ID. */
  itemChange: boolean;
};

function itemChangeRecovery(character: string | undefined) {
  const read = `character${character ? ` -c ${character}` : ''} --include inventory`;

  return [
    'The result is unclear. The item may already have been used or discarded; do not repeat the command.',
    `Check your HP, MP and inventory with \`${read}\`.`,
    'Even if nothing has changed, repeating the command could spend more items. Until you know what happened, stop using or discarding items and report the unclear result.',
  ].join(' ');
}

function isUnclear(detail: Record<string, unknown>) {
  const repetition = detail.repetition as AnySummary | undefined;

  return (
    detail.outcome === 'unknown' || repetition?.stopped_reason === 'unknown'
  );
}

// A thrown error never reaches withRenderedHints, so the CLI carries this
// short step in the failure envelope instead.
export function recoveryHint(
  detail: Record<string, unknown>,
  context: RecoveryContext,
): string | undefined {
  if (!isUnclear(detail)) return undefined;

  const activityId =
    typeof detail.activity_id === 'number' ? detail.activity_id : undefined;

  // With an activity ID the item is known to be in use, and reading that
  // activity gives its result.
  if (context.itemChange && activityId === undefined) {
    return itemChangeRecovery(context.character);
  }

  const requestId =
    typeof detail.request_id === 'string' ? detail.request_id : undefined;

  const parts = [
    'The result is unclear. Check what happened before taking another action.',
  ];

  if (context.activity) parts.push('Your activity may already have succeeded.');
  if (activityId) {
    // A walk goes on without this command, and each segment has its own ID.
    const lastingId = detail.remaining_locations ? undefined : activityId;
    parts.push(
      `Check your activity with \`${activityCommand(lastingId, context.character)}\`.`,
    );
  } else if (context.activity && !requestId) {
    // Without an ID, only the current or latest activity can identify what the
    // lost response accepted. A request ID reconciles the same request instead.
    const current = `activity${context.character ? ` -c ${context.character}` : ''}`;
    parts.push(
      `Check your current or latest activity with \`${current}\`. Compare its kind and time with your command. If you cannot tell whether it is the same activity, do not repeat the command.`,
    );
  }

  if (requestId) {
    parts.push(
      context.craft
        ? `Retry only that craft with the same recipe, fee limit and \`--request ${requestId}\` to check what happened. This will not start a second craft. Do not start another lot or repeat the remaining count.`
        : `Retry the same command with the same arguments and \`--request ${requestId}\` to check what happened. This will not repeat the action.`,
    );
  }

  return parts.join(' ');
}

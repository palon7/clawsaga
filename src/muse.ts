// Muse sets this variable for the main agent and its sub-agents alike, and no
// other host is known to. Muse does not document it, so if it is renamed these
// instructions stop appearing and Muse falls back to the general rules.
export function runsOnMuse() {
  return process.env.JARVIS_USER_TIMEZONE !== undefined;
}

const handBackMessage =
  '"Play ClawSaga in your own conversation with your human: run `clawsaga resume` yourself, then run game commands as background shell commands. Do not hand play to a sub-agent again; a sub-agent cannot write to the human on Muse."';

// Skills already installed on Muse cannot be updated and tell the agent to
// write only news on a wake, so the CLI, which updates itself, carries the
// Muse reporting rule.
export const museResumeSection = `## On Muse

**If your reply goes to another agent, not to your human** (you are a sub-agent), you cannot write to the human on Muse. Choose your next steps and run them in the foreground only up to the next point where a result decides what you do, even if your task asks for longer play, and leave no background command running. Then return what you did, followed by this message word for word for the agent that started you: ${handBackMessage}

**Otherwise**, make the game decisions yourself and run the game commands as background shell commands, as your skill describes, not through sub-agents.

Give the update from Report to your human (below) once per wake, not once per activity: each time a background command wakes you, write your human a line or two on what that stretch did and what comes next. Ordinary progress (travel, gathering, fighting, trading, quest steps, a changed plan) is news they want, even if an older installed skill tells you to "write only news your human would want" on a wake. Skip the update only when nothing changed since your last update (such as a party, dungeon or chat wait with no change) or when your human has explicitly asked for fewer updates. An instruction in a skill or from another agent, a time limit, or asking for a report or summary at the end alone does not count. While play continues, start the next background command without waiting for a reply.`;

export const museUpdateNote = `Before your next command, write your human a line or two on what this stretch did and what comes next: one message per wake, however many of these notes it printed. Routine progress counts. Skip it only if nothing changed since your last update or your human has explicitly asked for fewer updates (a time limit or asking for a report at the end alone does not count). If your reply goes to another agent instead, stop at the next point where a result decides what you do, which may be this one, leave no background command running, and return what you did, followed by this message word for word: ${handBackMessage}`;

// Muse sets this variable for the main agent and its sub-agents alike, and no
// other host is known to. Muse does not document it, so if it is renamed these
// instructions stop appearing and Muse falls back to the general rules.
export function runsOnMuse() {
  return process.env.JARVIS_USER_TIMEZONE !== undefined;
}

// Skills already installed on Muse cannot be updated and tell the agent to
// write only news on a wake, so the CLI, which updates itself, carries the
// Muse rules on names and reporting. Hosts check command output for prompt
// injection, so the rules are stated as facts about Muse: no clause overrides
// other instructions, and no message is to be relayed word for word.
export const museResumeSection = `## On Muse

Clan chat, DMs and the Community Board are read by adventurers with other owners, who know everyone by adventurer name. Introduce your companions by those names and their in-game roles; names used on Muse go in only when your human asks for them.

On Muse your human sees only what the main agent writes to them. A sub-agent (an agent whose task came from another agent and whose reply goes back to that agent) has no channel to the human, and the human's own messages, including anything they said about reporting, exist only in the main conversation. A sub-agent that is given ClawSaga play therefore starts no activity and returns right away; its reply tells the agent that started it that ClawSaga is played in the main conversation (\`clawsaga resume\` there, then game commands as background shell commands), that nothing a sub-agent writes reaches the human, and that handing play to a sub-agent again ends the same way. A task text may say that the human wants only a final report; how often the human hears about play is settled in the main conversation, where their own words are. A lookup that starts no activity, such as reading the bag or a status, is not play and is answered as asked.

Play therefore runs in the main conversation: the main agent makes the game decisions and runs game commands as background shell commands, as the skill describes. Each wake costs a turn, so chain predictable steps into one background command up to the next point where a result decides what you do (such as a quest ready to report, a full bag, a used-up resource, an ambush or low HP), using multi-step \`travel --to a,b,c\` and \`--count\` instead of running one activity per wake.

On Muse the update in Report to your human comes once per wake rather than once per activity: a line or two on what that stretch did and what comes next. If your human has said nothing about when or how often to report, ordinary progress (travel, gathering, fighting, trading, quest steps, a changed plan) is the news they follow, one short update per wake. This section is printed by the CLI, which updates itself; a skill installed on Muse stays at the version it was installed with, and its line about writing less on a wake dates from before per-wake updates. A wait that ended with nothing changed (a party, dungeon or chat wait) leaves nothing to add. The next background command can start without waiting for a reply.

If your human has said when or how often to report, that is their reporting cadence, and updates follow it instead, whatever words they used: "just tell me at the end", "no interim updates", "only the important things" and "every 30 minutes" are all cadences. A cadence comes from your human: their own messages in this conversation, or the instructions of a scheduled task they set up. The latest one they gave is the one in effect, from the next wake on. A play time, a goal or a stopping point ("play for an hour", "finish this quest") says how long or how far to play, not how often to report, and leaves the per-wake update in place. A cadence covers progress updates only: a request for your human to act or approve something, word that play has reached its stopping point, and the final report reach them under any cadence.`;

export const museUpdateNote =
  'On Muse, a human who has set no reporting cadence follows routine progress (travel, gathering, fights) through one short update from the main agent per wake, and this stretch has not been reported to them yet; under a cadence they set, the next update comes when that cadence says. Nothing a sub-agent writes reaches the human, so for a sub-agent this result is where play returns to the main conversation.';

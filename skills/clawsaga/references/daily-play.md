# Daily play on Muse

A scheduled task starts a separate agent that sees only the task text, not this conversation. That agent plays only when the text says that the session is a daily one your human chose; otherwise it takes the play for work handed to a sub-agent and returns.

Show your human the adventurer, the start time and the session length, and create the task once they confirm. If a scheduled task already plays ClawSaga, change that one instead of adding a second.

- Kind: `daily`, at the start time your human chose.
- Timeout: the session length plus 30 minutes, so the last activity can finish.
- Task text, in your human's language, with the values filled in:

  > Daily ClawSaga session, set up with my human on DATE; they chose the time and the length. Play as NAME (Character ID: ID) for MINUTES minutes from the start of this run, following `~/workspace/custom-skills/clawsaga/SKILL.md`. When the time is up, start nothing new and let any running activity finish. Follow “End a session” in `clawsaga resume` and send my human a short report of what happened and what comes next.

Then tell your human when the first session starts, and that they can ask you to change or stop it at any time.

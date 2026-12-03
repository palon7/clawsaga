import { execute } from './commands.js';
import { cliFailure } from './errors.js';
import type { AgentHint } from './protocol.js';
import { announcedCliUpdate } from './client.js';
import { recoverUpdate, updateAnnouncedCli } from './update.js';
import { createEventLog } from './event-log.js';
import { withDeliveredChat } from './party-chat.js';

const eventLog = createEventLog(process.argv.slice(2));
process.once('exit', (code) => {
  eventLog({ type: 'finish', exit_code: code });
});

// 出力の先頭だけを読むエージェントがいる。読み手が存在を予期できない項目を
// `data`より前に、判断に使わない時刻を最後に置く。
// client.tsが版を検査済みなので、エージェントへ出す出力には含めない。
function print(stream: NodeJS.WriteStream, value: object) {
  const { ok, error, hints, attention, server_time, ...rest } = value as Record<
    string,
    unknown
  >;

  delete rest.schema_version;
  const output = { ok, error, hints, attention, ...rest, server_time };
  eventLog({
    type: stream === process.stdout ? 'result' : 'notification',
    data: output,
  });
  stream.write(`${JSON.stringify(output)}\n`);
}

function printNote(note: string) {
  print(process.stderr, { hints: [{ note }] });
}

function printResult(
  value: object & { hints?: AgentHint[] | undefined; attention?: unknown },
) {
  // jqでstdoutだけを絞っても残るよう、stderrにも複写する。
  const { hints, attention } = value;
  if (hints?.length || attention !== undefined) {
    print(process.stderr, { hints, attention });
  }

  print(process.stdout, value);
}

try {
  const result = await execute(
    process.argv.slice(2),
    (value) => print(process.stderr, value as object),
    (command, input) => eventLog({ type: 'input', command, data: input }),
  );

  printResult(withDeliveredChat(result));
  process.exitCode = 'ok' in result && !result.ok ? 1 : 0;

  const announced = announcedCliUpdate();
  if (announced) await updateAnnouncedCli(announced, printNote);
} catch (error) {
  printResult(
    withDeliveredChat(cliFailure(await recoverUpdate(error, printNote))),
  );
  process.exitCode = 1;
}

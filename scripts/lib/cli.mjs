// Shared CLI helpers. Every script prints exactly one JSON object on stdout so
// skills can parse the result, and uses these exit codes:
//   0 success, 1 expected failure (bad input, refused action), 2 unexpected error.
import { parseArgs } from 'node:util';

export class UserError extends Error {
  constructor(message, details) {
    super(message);
    this.details = details;
  }
}

export function parseCli(options, { allowPositionals = false } = {}) {
  try {
    return parseArgs({ options, allowPositionals, strict: true });
  } catch (err) {
    throw new UserError(err.message);
  }
}

export function print(obj) {
  process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
}

export async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** Runs main(), prints its result as {ok:true,...} or a structured error. */
export async function run(main) {
  try {
    const result = await main();
    print({ ok: true, ...result });
    process.exitCode = 0;
  } catch (err) {
    if (err instanceof UserError) {
      print({ ok: false, error: err.message, ...(err.details ? { details: err.details } : {}) });
      process.exitCode = 1;
    } else {
      print({ ok: false, error: `Unexpected error: ${err?.message ?? String(err)}` });
      process.exitCode = 2;
    }
  }
}

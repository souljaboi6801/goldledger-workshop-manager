// Runs the due rules of the screens (frontend/lib/order-due.ts) on real API answers.
// stdin: [{fn, args}], stdout: the results in the same order. Used by test_due_screens.py.
import * as due from "../../frontend/lib/order-due.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const results = JSON.parse(input).map(({ fn, args }) => due[fn](...args));
process.stdout.write(JSON.stringify(results));

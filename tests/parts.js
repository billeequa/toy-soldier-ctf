// Lets scripts/run-tests.js spread one long test file over several processes.
// TEST_PART=2/6 keeps every sixth test, starting at the second. Unset, all tests run.
import nodeTest from 'node:test';

const [part, parts] = (process.env.TEST_PART ?? '1/1').split('/').map(Number);
let seen = 0;

export default function test(...args) {
  if (seen++ % parts === part - 1) nodeTest(...args);
}

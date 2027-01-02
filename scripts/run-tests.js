// Runs the Node tests in parallel: npm test
// Several processes share headless.test.js. The multiplayer tests use real
// sockets and timers, so they run by themselves once the rest have finished.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';

const PARTS = 8;
const jobs = Array.from({ length: PARTS }, (_, i) => ({ file: 'headless', part: `${i + 1}/${PARTS}` }));
jobs.push({ file: 'performance' }, { file: 'flanders' });

const totals = { tests: 0, pass: 0, fail: 0 };
const failures = [];

function run({ file, part }) {
  const name = file + (part ? ` ${part}` : '');
  const env = { ...process.env };
  if (part) env.TEST_PART = part;
  const child = spawn(process.execPath, ['--test', '--test-reporter=spec', `tests/${file}.test.js`], { env });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  return new Promise(resolve => child.on('close', code => {
    const count = key => Number(output.match(new RegExp(`^ℹ ${key} (\\d+)`, 'm'))?.[1] ?? 0);
    for (const key of Object.keys(totals)) totals[key] += count(key);
    console.log(output.replace(/^ℹ .*\n/gm, '').trimEnd());
    console.log(`--- ${name}: ${count('pass')} passed, ${count('fail')} failed\n`);
    // A part that reports no tests has crashed or lost its tests.
    if (code || !count('tests')) failures.push(name);
    resolve();
  }));
}

const started = Date.now();
const queue = [...jobs];
await Promise.all(Array.from({ length: Math.max(1, availableParallelism()) }, async () => {
  while (queue.length) await run(queue.shift());
}));
await run({ file: 'multiplayer' });

console.log(`${totals.pass} of ${totals.tests} tests passed in ${((Date.now() - started) / 1000).toFixed(0)} s`);
if (failures.length) {
  console.log('Failed: ' + failures.join(', '));
  process.exitCode = 1;
}

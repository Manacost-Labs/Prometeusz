// AC14, first part: parseHpr of a long Battlegrounds file (3000+ steps) has a median of at most 150 ms on the
// owner's PC. Run: npm run -w @hearthpulse/hpr bench (not part of `check`: a wall-clock number belongs to a bench).
import { expect, test } from 'vitest';
import { parseHpr } from '../src/index.ts';
import { fixture, replayOf } from './fixtures.ts';
import { longReplay } from './gen-long.ts';

const text = longReplay(fixture('battlegrounds-5th.web.hpr'), 3000);

test('parseHpr of a long Battlegrounds game', async ({ annotate, bench }) => {
  const steps = replayOf(parseHpr(text)).steps.length;
  expect(steps).toBeGreaterThanOrEqual(3000);

  const result = await bench('parseHpr', () => {
    parseHpr(text);
  }).run({ time: 3000, warmupTime: 500 });
  const median = result.latency.p50;
  await annotate(`${String(steps)} steps, ${String(text.split('\n').length)} lines, ${String(Math.round(text.length / 1024))} KB: `
    + `median ${median.toFixed(2)} ms, p99 ${result.latency.p99.toFixed(2)} ms, ${String(result.latency.samplesCount)} runs`);

  expect(median).toBeLessThanOrEqual(150);
});

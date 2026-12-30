import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelAt, xpFor, type Point } from '../src/modules/levels/curve.ts';
// @ts-expect-error The website is plain JavaScript.
import { costOf } from '../web/steps.js';

test('a curve drawn by hand goes through its points, has no highest level, and is the one the website shows', () => {
  const curves: Point[][] = [
    [[1, 100], [15, 400], [30, 900], [40, 2000]],
    [[1, 500], [10, 50], [50, 50]],
    [[1, 1000], [20, 3000], [21, 1]],
    [[1, 1], [2, 1]],
    [[1, 5], [1000, 1_000_000_000]],
  ];
  for (const curvePoints of curves) {
    const curve = { curve: 'custom', levelXp: 100, growth: 5, curvePoints };
    const last = curvePoints.at(-1)![0];
    const takes = (level: number) => xpFor(curve, level) - xpFor(curve, level - 1);
    for (const [level, xp] of curvePoints) assert.equal(takes(level), xp);
    const shown = costOf(curve);
    for (let level = 1; level <= last + 60; level++) {
      assert.ok(takes(level) >= 1, `level ${level} takes something`);
      assert.ok(Math.abs(takes(level) - shown(level)) <= 1, `level ${level} takes ${takes(level)}, and the website says ${shown(level)}`);
      assert.equal(levelAt(curve, xpFor(curve, level)), level);
      assert.equal(levelAt(curve, xpFor(curve, level) - 1), level - 1);
    }
    assert.ok(takes(last + 50) >= takes(last), 'never down after the last point');
    assert.ok(levelAt(curve, Number.MAX_SAFE_INTEGER) > last, 'and never stuck, whatever someone has earned');
  }
  for (const curve of ['linear', 'exponential']) {
    for (const level of [1, 2, 30]) assert.ok(Math.abs(xpFor({ curve, levelXp: 100, growth: 5 }, level) - xpFor({ curve, levelXp: 100, growth: 5 }, level - 1) - costOf({ curve, levelXp: 100, growth: 5 })(level)) <= 1);
  }
});

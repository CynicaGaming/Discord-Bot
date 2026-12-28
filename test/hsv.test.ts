import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error The website is plain JavaScript.
import { readHex, toHex, toHsv } from '../web/hsv.js';

test('colors survive being taken apart and put together', () => {
  for (let i = 0; i < 0x1000000; i += 4099) {
    const hex = `#${i.toString(16).padStart(6, '0')}`;
    const { hue, saturation, value } = toHsv(hex);
    assert.equal(toHex(hue, saturation, value), hex);
  }
  assert.deepEqual([0, 60, 120, 180, 240, 300].map((hue) => toHex(hue, 1, 1)), ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff']);
});

test('codes can be typed in every usual way', () => {
  assert.deepEqual(['#AbC', 'abc', ' #F2B84B ', 'f2b84b', '#12345', 'red', ''].map(readHex), ['#aabbcc', '#aabbcc', '#f2b84b', '#f2b84b', null, null, null]);
});

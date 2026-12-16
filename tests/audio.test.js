import test from "node:test";
import assert from "node:assert/strict";
import { tapeMark } from "../src/audio/tape.js";

test("rewinding to the same segment reproduces the same tape wear", () => {
  const mark = tapeMark("track", 3, 5);
  assert.deepEqual(tapeMark("track", 3, 5), mark);
  assert.notDeepEqual(tapeMark("other", 3, 5), mark);
  for (let block = 0; block < 100; block++) {
    const { time, depth } = tapeMark("track", block, 5);
    assert.ok(time >= block * 5 && time < (block + 1) * 5);
    assert.ok(depth >= 0 && depth <= 1);
  }
});

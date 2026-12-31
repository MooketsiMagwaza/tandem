import assert from 'node:assert/strict'
import test from 'node:test'
import { summarize } from '../../tools/phone-frames.mjs'

test('phone frame timing uses headers, skips flagged frames and counts each refresh once', () => {
  const result = summarize(`---PROFILEDATA---
Flags,IntendedVsync,Unused,FrameCompleted,
0,10000000,0,16000000,
1,15000000,0,16000000,
0,20000000,0,24000000,
0,20000000,0,29000000,
0,30000000,0,9223372036854775807,
0,30000000,0,36000000,
---PROFILEDATA---`)
  assert.deepEqual(result, { frames: 3, seconds: .02, fps: 100, p95ms: 9, over120HzBudget: 1 })
  assert.throws(() => summarize(''), /Too few/)
})

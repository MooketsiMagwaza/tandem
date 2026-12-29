import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack, read, unpack, write } from '../src/scripts/peer.ts'
const end = { ufrag: 'aB+/', pwd: 'x'.repeat(22) + '+/', print: '0f'.repeat(32), at: ['192.168.1.20:50000', '3f2504e0-4f89-41d3-9a0c-0305e82c3301.local:1234'] }
test('a code comes back as it went in', () => {
  assert.deepEqual(unpack(pack(end)), end)
  for (const type of ['offer', 'answer']) assert.deepEqual(read(write(end, type)), end)
})
test('a code from elsewhere is refused before it is used', () => {
  const bad = ['', 'https://example.com', '1', '2' + pack(end).slice(1), '1~%', pack({ ...end, pwd: 'short' }), pack({ ...end, print: 'zz' }), pack({ ...end, at: [] })]
  // A line break would add lines of somebody else's choosing to the description.
  for (const at of ['example.com:80', '1.2.3.4:99999', '1.2.3.4', '1.2.3.4:5\r\na=x']) bad.push(pack({ ...end, at: [at] }))
  bad.push(pack({ ...end, ufrag: 'abcd\r\na=x' }), pack({ ...end, at: Array(7).fill(end.at[0]) }))
  for (const b of bad) assert.throws(() => unpack(b), /not a Tandem code/, b)
})
test('addresses outside the local network are left out', () => {
  const sdp = write(end, 'offer') + 'a=candidate:9 1 udp 1 8.8.8.8 9 typ srflx\r\na=candidate:8 1 tcp 1 10.0.0.2 9 typ host tcptype active\r\n'
  assert.deepEqual(read(sdp).at, end.at)
})

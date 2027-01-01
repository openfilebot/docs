import test from 'node:test'
import assert from 'node:assert/strict'
import { readUsage, readHistory } from '../src/lib/mau.ts'

const actor = {
  getCurrentEpoch: async () => 692n,
  getMonthlyActiveUsers: async () => 0n,
  getMonthlyActiveUsersByEpoch: async epoch => epoch === 691n ? 9007199254740993n : 0n,
}
const missing = async () => { throw new Error('query not found') }

test('uses the ICP epoch, preserves zero and full Candid nat precision', async () => {
  assert.deepEqual(await readUsage(actor), { epoch: 692n, current: 0n, previous: 9007199254740993n })
})

test('missing current query is not reported as zero', async () => {
  await assert.rejects(readUsage({ ...actor, getMonthlyActiveUsers: missing }), /query not found/)
})

test('unavailable history does not discard the current estimate', async () => {
  const result = await readUsage({ ...actor, getMonthlyActiveUsersByEpoch: missing })
  assert.equal(result.current, 0n)
  assert.equal(result.previous, null)
})

test('backfill excludes the current and previous epochs and preserves gaps', async () => {
  const rows = await readHistory(692n, new AbortController().signal, {
    ...actor, getMonthlyActiveUsersByEpoch: async e => e === 689n ? missing() : 0n,
  })
  assert.equal(rows.length, 11)
  assert.deepEqual(rows[0], { epoch: 690n, count: 0n })
  assert.deepEqual(rows[1], { epoch: 689n, count: null })
  assert.equal(rows.at(-1).epoch, 680n)
})

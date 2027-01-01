import { Actor, HttpAgent } from '@icp-sdk/core/agent'
import { ICP } from './chains.ts'
import { createStore, get, set } from 'idb-keyval'

interface UsageQueries {
  getCurrentEpoch(): Promise<bigint>
  getMonthlyActiveUsers(): Promise<bigint>
  getMonthlyActiveUsersByEpoch(epoch: bigint): Promise<bigint>
}

function usageActor() {
  const agent = HttpAgent.createSync({
    host: ICP.gateway,
    retryTimes: 0,
    fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8_000) }),
  })
  return Actor.createActor<UsageQueries>(({ IDL }) => IDL.Service({
    getCurrentEpoch: IDL.Func([], [IDL.Nat], ['query']),
    getMonthlyActiveUsers: IDL.Func([], [IDL.Nat], ['query']),
    getMonthlyActiveUsersByEpoch: IDL.Func([IDL.Nat], [IDL.Nat], ['query']),
  }), { agent, canisterId: ICP.canister })
}

let client: UsageQueries | undefined
const store = createStore('haven-aol-mau', 'epochs')

// Only closed epochs are immutable. Never persist failures or partial totals.
async function closedEpoch(epoch: bigint, actor: UsageQueries) {
  const key = `${ICP.canister}:${epoch}`
  try {
    const cached = await get<bigint>(key, store)
    if (typeof cached === 'bigint' && cached >= 0n) return cached
  } catch {
    // IndexedDB can throw synchronously if storage is blocked.
  }
  const count = await actor.getMonthlyActiveUsersByEpoch(epoch).catch(() => null)
  if (count !== null) {
    try {
      await set(key, count, store)
    } catch {
      // Storage is optional, including when the browser is out of quota.
    }
  }
  return count
}

export async function readUsage(actor: UsageQueries = client ??= usageActor()) {
  // Ask ICP for the epoch rather than trusting the browser clock. Missing
  // methods during rollout must never be interpreted as zero activity.
  const [epoch, current] = await Promise.all([
    actor.getCurrentEpoch(),
    actor.getMonthlyActiveUsers(),
  ])
  const previous = epoch > 0n
    ? await closedEpoch(epoch - 1n, actor)
    : null
  return { epoch, current, previous }
}

export type EpochCount = { epoch: bigint; count: bigint | null }

// The first closed epoch is already in the summary. Limit concurrent reads
// on a fresh browser, and stop backfilling when the guide is closed.
export async function readHistory(epoch: bigint, signal: AbortSignal, actor: UsageQueries = client ??= usageActor()) {
  const rows: EpochCount[] = []
  for (let offset = 2n; offset <= 12n && offset <= epoch && !signal.aborted; offset += 2n) {
    const batch = [epoch - offset, epoch - offset - 1n].filter(e => e >= 0n && epoch - e <= 12n)
    rows.push(...await Promise.all(batch.map(async e => ({ epoch: e, count: await closedEpoch(e, actor) }))))
  }
  return rows
}

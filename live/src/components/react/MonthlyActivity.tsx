import { useEffect, useState } from 'react'
import type { EpochCount, readUsage } from '../../lib/mau.ts'
import { AOL } from '../../lib/protocol.ts'

type Usage = Awaited<ReturnType<typeof readUsage>>

export default function MonthlyActivity({ compact = false }: { compact?: boolean }) {
  const [usage, setUsage] = useState<Usage | null>()
  useEffect(() => {
    let stopped = false
    let timer: number
    async function refresh() {
      const result = await import('../../lib/mau.ts')
        .then(({ readUsage }) => readUsage())
        .catch(() => null)
      if (stopped) return
      setUsage(result)
      timer = window.setTimeout(refresh, 60_000)
    }
    void refresh()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [])

  const value = usage ? usage.current.toLocaleString('en-US') : usage === null ? 'Unavailable' : 'Loading…'
  const previous = usage?.previous?.toLocaleString('en-US') ?? 'Unavailable'
  if (compact) return (
    <a className="atlas-mau" href={`${import.meta.env.BASE_URL}codex/haven-aol/#monthly-active-users`}
       title="Monthly active users: estimated unique verified wallets across Haven in this 30-day epoch">
      <span className="label label-seal">ICP · MAU</span>
      <span className="atlas-telemetry-figure">{value}</span>
      <span className="atlas-telemetry-note">est. wallets{usage && ` · previous: ${previous}`}</span>
    </a>
  )
  return <>
    <p role="status"><strong>Current epoch{usage && ` ${usage.epoch}`}: {value}</strong></p>
    {usage && <History key={String(usage.epoch)} usage={usage} />}
  </>
}

function History({ usage }: { usage: Usage }) {
  const { epoch, current, previous } = usage
  const [older, setOlder] = useState<EpochCount[]>()
  useEffect(() => {
    const controller = new AbortController()
    void import('../../lib/mau.ts')
      .then(({ readHistory }) => readHistory(epoch, controller.signal))
      .then(rows => { if (!controller.signal.aborted) setOlder(rows) })
    return () => controller.abort()
  }, [epoch])

  const rows: EpochCount[] = [{ epoch, count: current }]
  if (epoch > 0n) rows.push({ epoch: epoch - 1n, count: previous })
  rows.push(...older ?? [])
  const peak = rows.reduce((max, { count }) => count !== null && count > max ? count : max, 1n)
  return (
    <table>
      <caption>Estimated wallets by 30-day epoch · newest first</caption>
      <thead><tr><th>Start (UTC)</th><th>Epoch</th><th>Wallets</th></tr></thead>
      <tbody>
        {rows.map(({ epoch: e, count }) => (
          <tr key={String(e)}>
            <td>{new Date(Number(e) * AOL.epochSeconds * 1000).toISOString().slice(0, 10)}</td>
            <td>{String(e)}{epoch === e && ' (partial)'}</td>
            <td style={{ width: '40%', fontVariantNumeric: 'tabular-nums' }}>
              {count?.toLocaleString('en-US') ?? 'Unavailable'}
              {count !== null && count > 0n && (
                <div aria-hidden="true" style={{ background: 'var(--seal)', height: 4, minWidth: 1,
                  width: `${Number(count * 10000n / peak) / 100}%` }} />
              )}
            </td>
          </tr>
        ))}
        {!older && <tr><td colSpan={3}>Loading earlier epochs…</td></tr>}
      </tbody>
    </table>
  )
}

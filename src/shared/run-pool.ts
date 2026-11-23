// 批量运行的共享调度器：图片 / 视频接口测试的可选并发都走这里。
// 上限 6 与浏览器对单域 HTTP/1.1 的连接数一致：再高浏览器自己排队，排队时间会被算进单条耗时与超时。
export const RUN_POOL_MAX = 6

/** 并发档：整数 1..6，非法值（含缺失）按 1（串行） */
export function clampConcurrency(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseInt(v, 10) : NaN
  if (!Number.isFinite(n)) return 1
  return Math.min(RUN_POOL_MAX, Math.max(1, Math.floor(n)))
}

/**
 * 按列表顺序派发，最多 limit 条在飞；每次空出一个槽位就挑「下标最小且依赖已全部落定」的待跑项。
 * - run 抛错同样算落定，不中断整批
 * - shouldStop() 为真时不再派发新项，已在跑的跑完才返回
 * - deps[i] 是 i 依赖的下标；越界 / 自指 / 指向后面项的依赖会被忽略（不会死锁）
 * - gapMs：每条落定后等这么久才释放槽位（图片工具沿用原来的 150ms 间隔）
 * - limit=1 时严格按列表顺序串行，与原来的 for 循环行为一致
 */
export async function runPool<T>(items: readonly T[], opts: {
  limit: number
  deps?: readonly (readonly number[])[]
  shouldStop: () => boolean
  run: (item: T, index: number) => Promise<void>
  gapMs?: number
}): Promise<void> {
  const n = items.length
  if (!n) return
  const limit = Math.min(clampConcurrency(opts.limit), n)
  const gapMs = Math.max(0, opts.gapMs ?? 0)
  const settled = new Array<boolean>(n).fill(false)
  const pending = new Set<number>()
  for (let i = 0; i < n; i++) pending.add(i)

  const ready = (i: number) => {
    for (const d of opts.deps?.[i] ?? []) {
      if (d >= 0 && d < i && !settled[d]) return false
    }
    return true
  }

  const inFlight = new Set<Promise<void>>()
  const spawn = (i: number) => {
    pending.delete(i)
    const p = (async () => {
      try { await opts.run(items[i], i) } catch { /* 单条失败不中断批量 */ }
      settled[i] = true
      if (gapMs) await new Promise(r => setTimeout(r, gapMs))
    })()
    inFlight.add(p)
    void p.finally(() => inFlight.delete(p))
  }

  while (pending.size || inFlight.size) {
    if (!opts.shouldStop()) {
      let progressed = true
      while (progressed && inFlight.size < limit && pending.size) {
        progressed = false
        for (const i of [...pending]) {
          if (inFlight.size >= limit) break
          if (ready(i)) { spawn(i); progressed = true }
        }
      }
    }
    if (!inFlight.size) break
    await Promise.race(inFlight)
  }
}

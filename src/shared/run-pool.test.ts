import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RUN_POOL_MAX, clampConcurrency, runPool } from './run-pool.ts'

/** 手动控制落定时机的 run：记录起飞/落地顺序与在飞峰值 */
function tracked() {
  const order: string[] = []
  let inFlight = 0
  let maxInFlight = 0
  const gates = new Map<number, () => void>()
  const make = (fail = false) => async (_item: number, i: number) => {
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    order.push(`start:${i}`)
    await new Promise<void>(resolve => gates.set(i, () => {
      gates.delete(i)
      order.push(`end:${i}`)
      inFlight--
      resolve()
    }))
    if (fail) throw new Error(`case ${i} failed`)
  }
  const finish = (i: number) => gates.get(i)!()
  const running = () => [...gates.keys()]
  return { order, make, finish, running, max: () => maxInFlight }
}

const noStop = () => false

describe('clampConcurrency', () => {
  it('非法值按 1，整数收进 1..6', () => {
    assert.equal(clampConcurrency(0), 1)
    assert.equal(clampConcurrency(NaN), 1)
    assert.equal(clampConcurrency('x'), 1)
    assert.equal(clampConcurrency(undefined), 1)
    assert.equal(clampConcurrency(99), RUN_POOL_MAX)
    assert.equal(clampConcurrency('3'), 3)
    assert.equal(clampConcurrency(2.9), 2)
    assert.equal(clampConcurrency(-2), 1)
  })
})

describe('runPool', () => {
  it('limit=1 严格按列表顺序串行：前一条未落定后一条不起飞', async () => {
    const t = tracked()
    const done = runPool([0, 1, 2, 3], { limit: 1, shouldStop: noStop, run: t.make() })
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 0))
      assert.deepEqual(t.running(), [i])
      t.finish(i)
    }
    await done
    assert.deepEqual(t.order, [0, 1, 2, 3].flatMap(i => [`start:${i}`, `end:${i}`]))
  })

  it('limit=1 顺序执行：前一条未落定后一条不起飞', async () => {
    const order: string[] = []
    await runPool([0, 1, 2], {
      limit: 1,
      shouldStop: noStop,
      run: async (_item, i) => { order.push(`run:${i}`) },
    })
    assert.deepEqual(order, ['run:0', 'run:1', 'run:2'])
  })

  it('limit=3 在飞数封顶 3，落地后补位', async () => {
    const t = tracked()
    const done = runPool([0, 1, 2, 3, 4], { limit: 3, shouldStop: noStop, run: t.make() })
    await new Promise(r => setTimeout(r, 0))
    assert.deepEqual(t.running(), [0, 1, 2])
    t.finish(0)
    await new Promise(r => setTimeout(r, 0))
    assert.deepEqual(t.running(), [1, 2, 3])
    t.finish(1); t.finish(2)
    await new Promise(r => setTimeout(r, 0))
    assert.deepEqual(t.running(), [3, 4])
    t.finish(3); t.finish(4)
    await done
    assert.equal(t.max(), 3)
  })

  it('依赖：前置落定后才起飞，前置失败也算落定', async () => {
    const order: string[] = []
    const gates = new Map<number, (e?: Error) => void>()
    const run = async (_item: number, i: number) => {
      order.push(`start:${i}`)
      await new Promise<void>((resolve, reject) => gates.set(i, (e) => e ? reject(e) : resolve()))
      order.push(`end:${i}`)
    }
    const done = runPool([0, 1, 2], { limit: 3, deps: [[], [], [1]], shouldStop: noStop, run })
    await new Promise(r => setTimeout(r, 0))
    // 2 等 1，只有 0、1 起飞
    assert.deepEqual(order, ['start:0', 'start:1'])
    gates.get(1)!(new Error('boom'))
    await new Promise(r => setTimeout(r, 0))
    assert.deepEqual(order, ['start:0', 'start:1', 'start:2'])
    gates.get(0)!(); gates.get(2)!()
    await done
  })

  it('停止后不再派发新项，已在飞的跑完', async () => {
    const t = tracked()
    let stop = false
    const done = runPool([0, 1, 2, 3], { limit: 2, shouldStop: () => stop, run: t.make() })
    await new Promise(r => setTimeout(r, 0))
    assert.deepEqual(t.running(), [0, 1])
    stop = true
    t.finish(0)
    await new Promise(r => setTimeout(r, 0))
    // 空出的槽位不再补新项
    assert.deepEqual(t.running(), [1])
    t.finish(1)
    await done
    assert.deepEqual(t.order, ['start:0', 'start:1', 'end:0', 'end:1'])
  })

  it('limit 超出 items.length 与上限值都被钳住', async () => {
    const t = tracked()
    const done = runPool([0, 1], { limit: 99, shouldStop: noStop, run: t.make() })
    await new Promise(r => setTimeout(r, 0))
    assert.deepEqual(t.running(), [0, 1])
    t.finish(0); t.finish(1)
    await done
    const order: number[] = []
    await runPool([0, 1, 2], { limit: 0, shouldStop: noStop, run: async (_i, idx) => { order.push(idx) } })
    assert.deepEqual(order, [0, 1, 2])
  })

  it('非法依赖（指向后面项 / 自指 / 越界）被忽略，不死锁', async () => {
    const order: number[] = []
    await runPool([0, 1, 2], {
      limit: 2,
      deps: [[2], [1], [-1]],
      shouldStop: noStop,
      run: async (_i, idx) => { order.push(idx) },
    })
    assert.deepEqual(order.sort(), [0, 1, 2])
  })

  it('run 抛错不中断整批', async () => {
    const order: number[] = []
    await runPool([0, 1, 2], {
      limit: 1,
      shouldStop: noStop,
      run: async (_i, idx) => { order.push(idx); if (idx === 1) throw new Error('x') },
    })
    assert.deepEqual(order, [0, 1, 2])
  })
})

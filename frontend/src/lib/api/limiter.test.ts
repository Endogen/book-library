import { describe, expect, it } from "vitest"
import { Limiter } from "./limiter"

const gate = () => {
  let open!: () => void
  const promise = new Promise<void>((r) => (open = r))
  return { promise, open }
}

describe("Limiter", () => {
  it("never runs more than `max` tasks at once and keeps FIFO order", async () => {
    const limiter = new Limiter(2)
    let running = 0
    let peak = 0
    const order: number[] = []
    const gates = [gate(), gate(), gate(), gate()]
    const tasks = gates.map((g, i) =>
      limiter.run(async () => {
        running++
        peak = Math.max(peak, running)
        order.push(i)
        await g.promise
        running--
        return i
      }),
    )
    await Promise.resolve()
    expect(order).toEqual([0, 1])
    gates[0].open()
    await tasks[0]
    await Promise.resolve()
    expect(order).toEqual([0, 1, 2])
    gates.slice(1).forEach((g) => g.open())
    expect(await Promise.all(tasks)).toEqual([0, 1, 2, 3])
    expect(peak).toBe(2)
  })

  it("drops a waiter whose signal aborts before it starts", async () => {
    const limiter = new Limiter(1)
    const g = gate()
    const first = limiter.run(() => g.promise)
    const ac = new AbortController()
    let started = false
    const second = limiter.run(async () => void (started = true), ac.signal)
    ac.abort()
    await expect(second).rejects.toBeDefined()
    g.open()
    await first
    expect(started).toBe(false)
  })

  it("refuses a signal that is already aborted, with a free slot or without", async () => {
    const limiter = new Limiter(1)
    let started = 0
    await expect(limiter.run(async () => void started++, AbortSignal.abort())).rejects.toBeDefined()
    const g = gate()
    const first = limiter.run(() => g.promise)
    await expect(limiter.run(async () => void started++, AbortSignal.abort())).rejects.toBeDefined()
    g.open()
    await first
    expect(started).toBe(0)
    expect(await limiter.run(async () => 1)).toBe(1) // no slot leaked
  })

  it("releases the slot when a task throws", async () => {
    const limiter = new Limiter(1)
    await expect(limiter.run(() => Promise.reject(new Error("x")))).rejects.toThrow("x")
    expect(await limiter.run(async () => 5)).toBe(5)
  })
})

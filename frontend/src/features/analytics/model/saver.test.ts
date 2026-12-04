import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Saver, type SaveOptions, type SaveStatus } from "./saver"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const setup = (save: (v: number, o: SaveOptions) => Promise<unknown>) => {
  const statuses: SaveStatus[] = []
  return { saver: new Saver<number>(save, (s) => statuses.push(s), 100), statuses }
}

describe("Saver", () => {
  it("saves only the last of a burst of edits", async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const { saver, statuses } = setup(save)
    saver.schedule(1)
    saver.schedule(2)
    saver.schedule(3)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(3, { keepalive: false })
    expect(statuses).toEqual(["dirty", "saving", "saved"])
  })

  it("queues an edit made during a save and saves it afterwards, in order", async () => {
    const gates: (() => void)[] = []
    const calls: number[] = []
    const { saver } = setup((v) => new Promise<void>((resolve) => (calls.push(v), gates.push(resolve))))
    saver.schedule(1)
    await vi.advanceTimersByTimeAsync(100)
    saver.schedule(2)
    await vi.advanceTimersByTimeAsync(100)
    expect(calls).toEqual([1]) // second save waits for the first
    gates[0]()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toEqual([1, 2])
    gates[1]()
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.status).toBe("saved")
  })

  it("reports a failure, keeps the value, and retries on flush", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined)
    const { saver } = setup(save)
    saver.schedule(7)
    await vi.advanceTimersByTimeAsync(100)
    expect(saver.status).toBe("error")
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(7, { keepalive: false })
    expect(saver.status).toBe("saved")
  })

  it("flush saves immediately without waiting for the delay", async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const { saver } = setup(save)
    saver.schedule(5)
    await saver.flush()
    expect(save).toHaveBeenCalledWith(5, { keepalive: false })
  })

  it("flush with nothing pending does nothing", async () => {
    const save = vi.fn()
    const { saver } = setup(save)
    expect(await saver.flush()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })

  it("flush tells whether the server has the last value", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined)
    const { saver } = setup(save)
    saver.schedule(1)
    expect(await saver.flush()).toBe(false)
    expect(saver.status).toBe("error")
    expect(await saver.flush()).toBe(true)
    expect(saver.status).toBe("saved")
  })

  it("flush waiting on a running save reports that save's retry failing too", async () => {
    let fail: (e: Error) => void = () => undefined
    const save = vi.fn().mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockRejectedValue(new Error("still offline"))
    const { saver } = setup(save)
    saver.schedule(1)
    await vi.advanceTimersByTimeAsync(100)
    const flushed = saver.flush()
    fail(new Error("offline"))
    expect(await flushed).toBe(false)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it("passes keepalive to the save when the page is going away", async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const { saver } = setup(save)
    saver.schedule(4)
    await saver.flush({ keepalive: true })
    expect(save).toHaveBeenCalledWith(4, { keepalive: true })
  })
})

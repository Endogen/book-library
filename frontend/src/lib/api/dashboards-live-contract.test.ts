/**
 * Dashboard endpoints against a REAL backend (skipped unless BOOKLIB_LIVE_URL is set):
 *
 *   BOOKLIB_LIVE_URL=http://127.0.0.1:8300 npm test -- dashboards-live-contract
 *
 * Every response goes through the app's zod schemas (`dashboardSchema`, `dashboardsSchema`), so a backend change the
 * frontend does not know about fails here first. Covers create, read, update, reorder, restore-defaults and delete,
 * and leaves the library as it found it: the dashboard it creates is deleted, a built-in it deletes is restored and the
 * tab order is put back.
 */
import { describe, expect, it } from "vitest"
import { analyticsQuerySchema, dashboardSchema, dashboardsSchema, toDashboardInput, type Dashboard, type DashboardInput, type Widget } from "./schemas/analytics"
import { expectStatus, liveCall, liveOwnerCookie, LIVE_BASE } from "./live-support"

const widget = (id: string, title: string): Widget => ({
  id,
  type: "kpi",
  title,
  query: analyticsQuerySchema.parse({ measures: ["books"] }),
  viz: {},
  layout: { x: 0, y: 0, w: 4, h: 2 },
})

const probe = (name: string): DashboardInput => ({ name, icon: null, is_default: false, widgets: [widget("probe-a", "Books")] })

const list = async (): Promise<Dashboard[]> => dashboardsSchema.parse(expectStatus(await liveCall("GET", "/dashboards"), 200))

describe.skipIf(!LIVE_BASE)("live dashboards contract", () => {
  it("creates, reads, updates and deletes a dashboard", async () => {
    const owner = await liveOwnerCookie()
    const created = dashboardSchema.parse(expectStatus(await liveCall("POST", "/dashboards", probe("Contract probe"), owner), 201))
    try {
      expect(created).toMatchObject({ name: "Contract probe", builtin: false, is_default: false })
      expect(created.widgets.map((w) => w.id)).toEqual(["probe-a"])

      const read = dashboardSchema.parse(expectStatus(await liveCall("GET", `/dashboards/${created.id}`), 200))
      expect(read).toEqual(created)
      expect((await list()).map((d) => d.id)).toContain(created.id)

      const edited = { ...toDashboardInput(read), name: "Contract probe 2", widgets: [...read.widgets, widget("probe-b", "Again")] }
      const updated = dashboardSchema.parse(expectStatus(await liveCall("PUT", `/dashboards/${created.id}`, edited, owner), 200))
      expect(updated).toMatchObject({ id: created.id, name: "Contract probe 2", position: created.position })
      expect(updated.widgets.map((w) => w.id)).toEqual(["probe-a", "probe-b"])
    } finally {
      expect((await liveCall("DELETE", `/dashboards/${created.id}`, undefined, owner)).status).toBe(204)
    }
    expect((await liveCall("GET", `/dashboards/${created.id}`)).body).toMatchObject({ error: { code: "dashboard_not_found" } })
  })

  it("refuses writes without the owner session and widgets the catalog does not know", async () => {
    expect((await liveCall("POST", "/dashboards", probe("Visitor probe"))).status).toBe(401)
    const owner = await liveOwnerCookie()
    const bad = { ...probe("Bad probe"), widgets: [{ ...widget("bad", "Bad"), query: { measures: ["bookz"] } }] }
    const res = await liveCall("POST", "/dashboards", bad, owner)
    expect(res.status).toBe(422)
    expect(JSON.stringify(res.body)).toContain("invalid_query")
    expect((await list()).some((d) => d.name === "Bad probe")).toBe(false)
  })

  it("reorders the tabs and the order sticks", async () => {
    const owner = await liveOwnerCookie()
    const before = await list()
    const ids = before.map((d) => d.id)
    try {
      const reversed = dashboardsSchema.parse(expectStatus(await liveCall("PUT", "/dashboards/order", { ids: [...ids].reverse() }, owner), 200))
      expect(reversed.map((d) => d.id)).toEqual([...ids].reverse())
      expect((await list()).map((d) => d.id)).toEqual([...ids].reverse())
    } finally {
      await liveCall("PUT", "/dashboards/order", { ids }, owner)
    }
    expect((await list()).map((d) => d.id)).toEqual(ids)
  })

  it("restores a deleted built-in dashboard in its place and returns only that one", async () => {
    const owner = await liveOwnerCookie()
    const before = await list()
    const victim = [...before].reverse().find((d) => d.builtin && !d.is_default)
    if (!victim?.slug) throw new Error("the library has no deletable built-in dashboard")
    expect((await liveCall("DELETE", `/dashboards/${victim.id}`, undefined, owner)).status).toBe(204)
    let restoredId = ""
    try {
      expect((await list()).some((d) => d.slug === victim.slug)).toBe(false)
      const restored = dashboardsSchema.parse(expectStatus(await liveCall("POST", "/dashboards/restore-defaults", {}, owner), 200))
      expect(restored.map((d) => d.slug)).toEqual([victim.slug])
      restoredId = restored[0].id
      expect(restored[0]).toMatchObject({ name: victim.name, builtin: true })
      expect(restored[0].widgets).toHaveLength(victim.widgets.length)
    } finally {
      // Same tab order as before (the restored dashboard has a new id and lands last).
      const now = await list()
      const slugOrder = before.map((d) => d.slug)
      const order = [...now].sort((a, b) => slugOrder.indexOf(a.slug ?? null) - slugOrder.indexOf(b.slug ?? null)).map((d) => d.id)
      if (restoredId) await liveCall("PUT", "/dashboards/order", { ids: order }, owner)
    }
    expect((await list()).map((d) => d.slug)).toEqual(before.map((d) => d.slug))
    expect((await liveCall("POST", "/dashboards/restore-defaults", {}, owner)).body).toEqual([])
  })
})

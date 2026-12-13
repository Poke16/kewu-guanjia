const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const store = require("../utils/store.js")
const calendarSync = require("../utils/calendar-sync.js")
const reminderUtils = require("../cloudfunctions/send-reminders/reminder-utils.js")
const dialog = require("../utils/dialog.js")

const ROOT = path.join(__dirname, "..")

test("TDesign dialog runs confirmation callbacks once and discards cancelled callbacks", () => {
  const page = {
    data: {},
    setData(changes) { Object.assign(this.data, changes) }
  }
  let confirmations = 0
  dialog.open(page, { title: "确认", content: "继续吗？", showCancel: false }, () => confirmations++)
  assert.equal(page.data.dialogVisible, true)
  assert.equal(page.data.dialogCancelBtn, false)
  dialog.confirm(page)
  dialog.confirm(page)
  assert.equal(page.data.dialogVisible, false)
  assert.equal(confirmations, 1)

  dialog.open(page, { title: "确认", content: "继续吗？" }, () => confirmations++)
  dialog.cancel(page)
  dialog.confirm(page)
  assert.equal(page.data.dialogVisible, false)
  assert.equal(confirmations, 1)
})

test("calendar sync selects only current-week active courses and marks each once", () => {
  const start = "2026-03-16"
  const selected = calendarSync.getWeekSchedule([
    { id: "before", date: "2026-03-15", start: "10:00" },
    { id: "first", date: "2026-03-16", start: "10:00", end: "11:00" },
    { id: "deleted", date: "2026-03-17", start: "10:00", isDeleted: true },
    { id: "last", date: "2026-03-22", start: "10:00" },
    { id: "cancelled", date: "2026-03-18", start: "10:00", status: "cancelled" },
    { id: "leave", date: "2026-03-19", start: "10:00", status: "leave" },
    { id: "completed", date: "2026-03-20", start: "10:00", status: "completed" },
    { id: "after", date: "2026-03-23", start: "10:00" }
  ], "2026-03-18")
  assert.deepEqual(selected.map(item => item.id), ["first", "completed", "last"])
  assert.equal(calendarSync.getWeekStart("2026-03-18"), start)

  const values = new Map()
  const storage = {
    getStorageSync: key => values.get(key),
    setStorageSync: (key, value) => values.set(key, value)
  }
  const first = { id: "first", date: "2026-03-16", start: "10:00", end: "11:00" }
  calendarSync.markEventSynced(start, first, storage)
  calendarSync.markEventSynced(start, first, storage)
  assert.deepEqual(calendarSync.getSyncedIds(start, storage), [calendarSync.getEventFingerprint(first)])
  assert.notEqual(
    calendarSync.getEventFingerprint(first),
    calendarSync.getEventFingerprint(Object.assign({}, first, { date: "2026-03-17" }))
  )
  assert.deepEqual(calendarSync.getSyncedIds("2026-03-23", storage), [])
})

test("calendar event timestamps preserve Beijing schedule time", () => {
  const event = calendarSync.toPhoneCalendarEvent({
    id: "p1",
    date: "2026-01-02",
    start: "09:30",
    end: "10:30",
    studentNames: ["小明", "小红"],
    topic: "课程主题"
  })
  assert.equal(event.startTime, Math.floor(Date.parse("2026-01-02T09:30:00+08:00") / 1000))
  assert.equal(event.endTime, Math.floor(Date.parse("2026-01-02T10:30:00+08:00") / 1000))
  assert.equal(event.title, "上课：小明、小红")
  assert.equal(event.description, "课程主题")
})

test("class reminder utility uses a fixed thirty-minute lead and skips missing subscriptions", () => {
  const now = Date.parse("2026-01-02T09:00:00+08:00")
  assert.deepEqual(reminderUtils.getReminderTarget(now), { date: "2026-01-02", time: "09:30" })
  assert.deepEqual(
    reminderUtils.getReminderTarget(Date.parse("2026-01-02T23:45:00+08:00")),
    { date: "2026-01-03", time: "00:15" }
  )
  assert.deepEqual(reminderUtils.dueSchedule([
    { id: "due", date: "2026-01-02", start: "09:30", status: "planned" },
    { id: "wrong-time", date: "2026-01-02", start: "10:00", status: "planned" },
    { id: "deleted", date: "2026-01-02", start: "09:30", isDeleted: true }
  ], now).map(item => item.id), ["due"])
  assert.equal(reminderUtils.shouldSendClassReminder({ openid: "teacher", classReminderEnabled: true, classReminderTemplateId: "" }), false)
  assert.equal(reminderUtils.shouldSendClassReminder({ openid: "teacher", classReminderEnabled: true, classReminderTemplateId: "configured" }), true)
  assert.equal(reminderUtils.isDailyReminderMinute(Date.parse("2026-01-02T18:00:00+08:00")), true)
})

test("class reminder settings default to blank and normalize opt-in state", () => {
  const settings = store.normalizeSettings({
    classReminderTemplateId: "  configured-id  ",
    classReminderEnabled: true
  })
  assert.equal(settings.classReminderTemplateId, "configured-id")
  assert.equal(settings.classReminderEnabled, true)
  assert.equal(store.normalizeSettings({}).classReminderTemplateId, "")
  assert.equal(store.normalizeSettings({}).classReminderEnabled, false)
})

test("toolbox exposes only four tools and requests calendar authorization on its action", () => {
  const toolboxWxml = fs.readFileSync(path.join(ROOT, "pages/toolbox/index.wxml"), "utf8")
  assert.equal((toolboxWxml.match(/class="tool-entry"/g) || []).length, 4)
  assert.match(toolboxWxml, /课表同步/)
  assert.match(toolboxWxml, /课前提醒/)
  assert.match(toolboxWxml, /话术模板库/)
  assert.match(toolboxWxml, /回收站/)
  assert.doesNotMatch(toolboxWxml, /toolbox-footer/)

  const toolboxJs = fs.readFileSync(path.join(ROOT, "pages/toolbox/index.js"), "utf8")
  assert.match(toolboxJs, /scope: "scope\.addPhoneCalendar"/)
  assert.match(toolboxJs, /wx\.addPhoneCalendar/)
  assert.match(toolboxJs, /wx\.requestSubscribeMessage/)

  const mineWxml = fs.readFileSync(path.join(ROOT, "pages/mine/index.wxml"), "utf8")
  assert.match(mineWxml, /工具箱/)
  assert.match(mineWxml, /备份与设置/)
  assert.doesNotMatch(mineWxml, /话术模板库|回收站/)
})

// --- 云函数注册：模板配置校验与合并（安全修复回归） ---
test("template id sanitize accepts only wechat template id characters", function () {
  assert.equal(reminderUtils.sanitizeTemplateId("abcDEF123_-"), "abcDEF123_-")
  assert.equal(reminderUtils.sanitizeTemplateId("  abc123  "), "abc123")
  assert.equal(reminderUtils.sanitizeTemplateId(""), "")
  assert.equal(reminderUtils.sanitizeTemplateId("bad id with spaces"), "")
  assert.equal(reminderUtils.sanitizeTemplateId("bad/id"), "")
  assert.equal(reminderUtils.sanitizeTemplateId("x".repeat(129)), "")
  assert.equal(reminderUtils.sanitizeTemplateId(undefined), "")
  assert.equal(reminderUtils.sanitizeTemplateId(123), "")
})

test("subscription settings merge keeps existing values on empty or invalid input", function () {
  const existing = { tomorrowTemplateId: "T1", renewalTemplateId: "T2", classReminderTemplateId: "T3" }
  assert.deepEqual(reminderUtils.mergeSubscriptionSettings(existing, {}), existing)
  assert.deepEqual(
    reminderUtils.mergeSubscriptionSettings(existing, { tomorrowTemplateId: "", renewalTemplateId: "bad id", classReminderTemplateId: "T9" }),
    { tomorrowTemplateId: "T1", renewalTemplateId: "T2", classReminderTemplateId: "T9" }
  )
  assert.deepEqual(
    reminderUtils.mergeSubscriptionSettings(null, { tomorrowTemplateId: "T8" }),
    { tomorrowTemplateId: "T8", renewalTemplateId: "", classReminderTemplateId: "" }
  )
})

// 云函数 main 用 wx-server-sdk 的桩做回归：register 不清空全局配置、未知 action 不发送。
const Module = require("node:module")

function createFakeCloud() {
  const docs = new Map()
  const sends = []
  function collection(name) {
    return {
      doc: function (id) {
        return {
          set: async function (payload) {
            docs.set(name + "/" + id, payload.data)
            return {}
          },
          get: async function () {
            if (!docs.has(name + "/" + id)) {
              const err = new Error("document not found")
              err.code = -1
              throw err
            }
            return { data: docs.get(name + "/" + id) }
          }
        }
      },
      where: function (cond) {
        return {
          limit: function () {
            return {
              get: async function () {
                const rows = []
                for (const [key, value] of docs.entries()) {
                  if (!key.startsWith(name + "/")) continue
                  if (Object.keys(cond).every(function (field) { return value[field] === cond[field] })) rows.push(value)
                }
                return { data: rows }
              }
            }
          }
        }
      },
      limit: function () {
        return {
          get: async function () {
            const rows = []
            for (const [key, value] of docs.entries()) {
              if (key.startsWith(name + "/")) rows.push(value)
            }
            return { data: rows }
          }
        }
      }
    }
  }
  return {
    docs: docs,
    sends: sends,
    wxContext: {},
    DYNAMIC_CURRENT_ENV: "test-env",
    init: function () {},
    getWXContext: function () { return this.wxContext },
    database: function () { return { collection: collection } },
    openapi: {
      subscribeMessage: {
        send: async function (payload) {
          sends.push(payload)
          return {}
        }
      }
    }
  }
}

const fakeCloud = createFakeCloud()
const originalLoad = Module._load
Module._load = function (request) {
  if (request === "wx-server-sdk") return fakeCloud
  return originalLoad.apply(this, arguments)
}
const cloudFunction = require("../cloudfunctions/send-reminders/index.js")
Module._load = originalLoad

test("cloud function register keeps global template ids on empty submit", async function () {
  fakeCloud.wxContext = { OPENID: "openid-1" }
  fakeCloud.docs.set("settings/subscription", {
    tomorrowTemplateId: "T-tomorrow",
    renewalTemplateId: "T-renewal",
    classReminderTemplateId: "T-class",
    updatedAt: new Date("2026-01-01T00:00:00Z")
  })
  const result = await cloudFunction.main({
    action: "register",
    tomorrowTemplateId: "",
    renewalTemplateId: "",
    classReminderTemplateId: "",
    classReminderEnabled: false
  }, { wxContext: { OPENID: "openid-1" } })
  assert.equal(result.ok, true)
  const settings = fakeCloud.docs.get("settings/subscription")
  assert.equal(settings.tomorrowTemplateId, "T-tomorrow")
  assert.equal(settings.renewalTemplateId, "T-renewal")
  assert.equal(settings.classReminderTemplateId, "T-class")
  const subscriber = fakeCloud.docs.get("subscribers/openid-1")
  assert.equal(subscriber.tomorrowTemplateId, "")
  assert.equal(subscriber.openid, "openid-1")
})

test("cloud function register drops invalid template ids but keeps valid ones", async function () {
  fakeCloud.wxContext = { OPENID: "openid-2" }
  const result = await cloudFunction.main({
    action: "register",
    tomorrowTemplateId: "bad id",
    renewalTemplateId: "T-new",
    classReminderTemplateId: "",
    classReminderEnabled: true
  }, { wxContext: { OPENID: "openid-2" } })
  assert.equal(result.ok, true)
  const settings = fakeCloud.docs.get("settings/subscription")
  assert.equal(settings.tomorrowTemplateId, "T-tomorrow")
  assert.equal(settings.renewalTemplateId, "T-new")
  assert.equal(settings.classReminderTemplateId, "T-class")
})

test("cloud function rejects unknown actions without sending", async function () {
  fakeCloud.wxContext = { OPENID: "openid-1" }
  const before = fakeCloud.sends.length
  const result = await cloudFunction.main({ action: "explode" }, { wxContext: { OPENID: "openid-1" } })
  assert.equal(result.ok, false)
  assert.equal(result.reason, "unknown-action")
  assert.equal(fakeCloud.sends.length, before)
})

test("cloud function sends daily reminders at 18:00 beijing time", async function () {
  fakeCloud.wxContext = { SOURCE: "wx_trigger" }
  fakeCloud.docs.set("schedule/plan-1", {
    id: "plan-1",
    date: "2026-01-03",
    start: "09:00",
    studentName: "小明",
    status: "planned"
  })
  fakeCloud.docs.set("students/stu-1", {
    id: "stu-1",
    name: "小明",
    status: "active",
    remaining: 2,
    renewalDate: "2026-01-10"
  })
  const realNow = Date.now
  Date.now = function () { return Date.parse("2026-01-02T18:00:00+08:00") }
  try {
    const before = fakeCloud.sends.length
    const result = await cloudFunction.main({ Type: "Timer", TriggerName: "send-reminders-daily" }, { wxContext: {} })
    assert.equal(result.ok, true)
    assert.equal(result.tomorrow, "2026-01-03")
    assert.equal(result.tomorrowCount, 1)
    assert.equal(result.renewalCount, 1)
    assert.equal(result.courseResult.sent, 2)
    assert.equal(result.renewalResult.sent, 2)
    assert.equal(fakeCloud.sends.length, before + 4)
  } finally {
    Date.now = realNow
  }
})

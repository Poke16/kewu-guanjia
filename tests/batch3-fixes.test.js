const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const Module = require("node:module")
const store = require("../utils/store.js")
const cloud = require("../utils/cloud.js")
const reminderUtils = require("../cloudfunctions/send-reminders/reminder-utils.js")

const STORAGE_KEY = "kewu-guanjia-v1"

function dataWith(overrides) {
  return Object.assign(store.emptyData(), overrides)
}

function copy(value) {
  return JSON.parse(JSON.stringify(value))
}

function loadPageDefinition(relativePath) {
  const resolvedPath = require.resolve(relativePath)
  const cachedModule = require.cache[resolvedPath]
  const previousPage = global.Page
  let definition
  delete require.cache[resolvedPath]
  global.Page = function (pageDefinition) { definition = pageDefinition }
  try {
    require(resolvedPath)
  } finally {
    global.Page = previousPage
    if (cachedModule) require.cache[resolvedPath] = cachedModule
    else delete require.cache[resolvedPath]
  }
  return definition
}

async function mockCloudSync(options) {
  const previousWx = global.wx
  const storage = new Map([[store.SETTINGS_KEY, Object.assign(store.emptySettings(), { cloudEnvId: "batch3-test-env" })]])
  const localWrites = []
  const uploaded = []
  const reads = []
  storage.set(STORAGE_KEY, copy(options.storedData))
  const database = {
    collection(name) {
      if (name === options.missingCollection && options.missingCollectionSynchronously) {
        throw new Error("collection does not exist")
      }
      let limit = Infinity
      let offset = 0
      const get = () => {
        reads.push({ collection: name, limit: limit, offset: offset })
        if (name === options.missingCollection) return Promise.reject(new Error("collection does not exist"))
        return Promise.resolve({ data: ((options.cloudRows && options.cloudRows[name]) || []).slice(offset, offset + Math.min(limit, 20)) })
      }
      const query = {
        get: get,
        limit: function (value) { limit = value; return this },
        skip: function (value) { offset = value; return this }
      }
      return {
        where: function () { return query },
        get: get,
        doc: function (id) {
          return {
            set: function (request) {
              uploaded.push({ collection: name, id: id, data: request.data })
              return Promise.resolve()
            }
          }
        }
      }
    }
  }
  global.wx = {
    getStorageSync(key) {
      if (key === STORAGE_KEY && options.failStorageRead) throw new Error("storage read failed")
      return storage.get(key)
    },
    setStorageSync(key, value) {
      storage.set(key, value)
      if (key === STORAGE_KEY) localWrites.push(value)
    },
    cloud: { init: function () {}, database: function () { return database } }
  }
  try {
    cloud.configureEnvironment("batch3-test-env")
    const pending = cloud.syncAll(options.inputData)
    if (options.latestData) storage.set(STORAGE_KEY, copy(options.latestData))
    const result = await pending
    return { result: result, storedData: storage.get(STORAGE_KEY), localWrites: localWrites, uploaded: uploaded, reads: reads }
  } finally {
    cloud.configureEnvironment("")
    global.wx = previousWx
  }
}

function createFakeReminderCloud() {
  const docs = new Map()
  const sends = []
  const stats = { subscriberListReads: 0, settingsReadFails: false, settingsSetCalls: 0 }
  function collection(name) {
    const prefix = name + "/"
    function matchingRows(condition) {
      return Array.from(docs.entries()).filter(function (entry) {
        return entry[0].indexOf(prefix) === 0 &&
          Object.keys(condition || {}).every(function (key) { return entry[1][key] === condition[key] })
      }).map(function (entry) { return entry[1] })
    }
    return {
      doc(id) {
        const key = prefix + id
        return {
          set: async function (request) {
            if (name === "settings") stats.settingsSetCalls++
            docs.set(key, request.data)
            return {}
          },
          get: async function () {
            if (name === "settings" && stats.settingsReadFails) throw new Error("settings read failed")
            if (!docs.has(key)) throw new Error("document not found")
            return { data: docs.get(key) }
          }
        }
      },
      where(condition) {
        return { limit: function () { return { get: async function () { return { data: matchingRows(condition) } } } } }
      },
      limit() {
        if (name === "subscribers") stats.subscriberListReads++
        return { get: async function () { return { data: matchingRows({}) } } }
      }
    }
  }
  return {
    docs: docs,
    sends: sends,
    stats: stats,
    wxContext: {},
    DYNAMIC_CURRENT_ENV: "test-env",
    init: function () {},
    getWXContext: function () { return this.wxContext },
    database: function () { return { collection: collection } },
    openapi: { subscribeMessage: { send: async function (payload) { sends.push(payload); return {} } } }
  }
}

const fakeReminderCloud = createFakeReminderCloud()
const originalModuleLoad = Module._load
let sendReminders
try {
  Module._load = function (request) {
    if (request === "wx-server-sdk") return fakeReminderCloud
    return originalModuleLoad.apply(this, arguments)
  }
  sendReminders = require("../cloudfunctions/send-reminders/index.js")
} finally {
  Module._load = originalModuleLoad
}

function resetFakeReminderCloud() {
  fakeReminderCloud.docs.clear()
  fakeReminderCloud.sends.length = 0
  fakeReminderCloud.stats.subscriberListReads = 0
  fakeReminderCloud.stats.settingsReadFails = false
  fakeReminderCloud.stats.settingsSetCalls = 0
  fakeReminderCloud.wxContext = {}
}

function leaveSchedule() {
  return {
    id: "p1",
    studentId: "s1",
    studentName: "小明",
    date: "2026-12-09",
    start: "18:00",
    end: "19:00",
    topic: "课程",
    price: 200,
    status: "planned"
  }
}

test("batch3 group1: switching makeup to refund removes and blocks the old makeup", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 200, remaining: 3, consumed: 0 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  const leave = data.leaves[0]
  const makeup = data.schedule.find(item => item.id === leave.makeupScheduleId)

  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 120 }).ok, true)
  assert.equal(makeup.isDeleted, true)
  assert.equal(leave.makeupScheduleId, null)
  const confirmation = store.confirmLesson(data, makeup.id)
  assert.equal(confirmation.ok, false)
  assert.equal(data.students[0].remaining, 3)
  assert.equal(data.students[0].consumed, 0)
  assert.equal(data.lessons.length, 0)
})

test("batch3 group1: switching refund to makeup reverses the refund and restores the todo", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 200 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 120 }).ok, true)
  const leave = data.leaves[0]
  const refund = data.income.find(item => item.id === leave.refundIncomeId)

  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  assert.equal(refund.isDeleted, true)
  assert.equal(leave.refundIncomeId, null)
  assert.equal(leave.refundAmount, 0)
  assert.equal(leave.makeupStatus, "pending")
  assert.equal(leave.processingStatus, "pendingMakeup")
  assert.equal(store.listMakeupTodos(data).length, 1)
  assert.equal(data.schedule[0].status, "leave")
})

test("batch3 group1: changing an existing makeup date updates it and conflicts do not mutate it", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 200 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  const leave = data.leaves[0]
  const makeup = data.schedule.find(item => item.id === leave.makeupScheduleId)
  data.schedule.push({
    id: "p2",
    studentId: "s1",
    date: "2026-12-22",
    start: "18:30",
    end: "19:30",
    status: "planned"
  })
  const beforeConflict = JSON.parse(JSON.stringify(data))
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-22" }).ok, false)
  assert.deepEqual(data, beforeConflict)

  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-21" }).ok, true)
  assert.equal(leave.makeupDate, "2026-12-21")
  assert.equal(makeup.date, "2026-12-21")
  assert.equal(leave.makeupScheduleId, makeup.id)
})

test("batch3 group1: changing a refund amount updates its income record", () => {
  const data = dataWith({ schedule: [leaveSchedule()] })
  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 120 }).ok, true)
  const leave = data.leaves[0]
  const refund = data.income.find(item => item.id === leave.refundIncomeId)

  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 180 }).ok, true)
  assert.equal(refund.amount, -180)
  assert.equal(leave.refundAmount, 180)
  assert.equal(store.netIncome(data), -180)
})

test("batch3 group1: invalid leave handling creates no leave and leaves existing data unchanged", () => {
  const data = dataWith({
    schedule: [
      leaveSchedule(),
      { id: "p2", studentId: "s1", date: "2026-12-22", start: "18:00", end: "19:00", status: "planned" }
    ]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", {}).ok, false)
  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 0 }).ok, false)
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-22" }).ok, false)
  assert.equal(data.leaves.length, 0)
  assert.equal(data.schedule.length, 2)

  const lessonData = dataWith({
    lessons: [{ id: "l1", studentId: "s1", date: "2026-12-09", start: "18:00", end: "19:00" }],
    leaves: [{ id: "lv1", studentId: "s1", lessonId: "l1", makeupDate: "2026-12-16", makeupStatus: "pending" }],
    schedule: [{ id: "busy", date: "2026-12-22", start: "18:00", end: "19:00", status: "planned" }]
  })
  const beforeLessonConflict = JSON.parse(JSON.stringify(lessonData))
  assert.equal(store.applyLeaveHandling(lessonData, "l1", "makeup", { makeupDate: "2026-12-22" }).ok, false)
  assert.deepEqual(lessonData, beforeLessonConflict)
})

test("batch3 group2: deleting and restoring a confirmed lesson reverses its hour balance once", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 2, consumed: 1 }],
    lessons: [
      { id: "l1", studentId: "s1", confirmed: true },
      { id: "l2", studentId: "s1", confirmed: false }
    ]
  })

  assert.equal(store.softDeleteLesson(data, "l1"), true)
  assert.equal(data.students[0].remaining, 3)
  assert.equal(data.students[0].consumed, 0)
  assert.equal(store.softDeleteLesson(data, "l1"), true)
  assert.equal(data.students[0].remaining, 3)

  assert.equal(store.restoreLessonRecord(data, "l1"), true)
  assert.equal(data.students[0].remaining, 2)
  assert.equal(data.students[0].consumed, 1)
  assert.equal(store.restoreLessonRecord(data, "l1"), true)
  assert.equal(data.students[0].remaining, 2)

  assert.equal(store.softDeleteLesson(data, "l2"), true)
  assert.equal(data.students[0].remaining, 2)
  assert.equal(data.students[0].consumed, 1)
})

test("batch3.7 group2: lesson income follows the latest lesson delete or restore action", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 2, consumed: 1 }],
    lessons: [{ id: "l1", studentId: "s1", confirmed: true }],
    income: [{ id: "i1", lessonId: "l1", studentId: "s1", type: "lesson", amount: 100 }]
  })
  const lesson = data.lessons[0]
  const income = data.income[0]
  const assertState = (lessonDeleted, incomeDeleted, remaining, consumed, netIncome) => {
    assert.equal(!!lesson.isDeleted, lessonDeleted)
    assert.equal(!!income.isDeleted, incomeDeleted)
    assert.equal(data.students[0].remaining, remaining)
    assert.equal(data.students[0].consumed, consumed)
    assert.equal(store.netIncome(data), netIncome)
  }

  assertState(false, false, 2, 1, 100)
  assert.equal(store.softDelete(data, "students", "s1", 123), true)
  assertState(true, true, 2, 1, 0)
  assert.equal(store.restoreLessonRecord(data, "l1"), true)
  assertState(false, false, 2, 1, 100)
  assert.equal(store.softDeleteLesson(data, "l1", 456), true)
  assertState(true, true, 3, 0, 0)
  assert.equal(store.restoreRecord(data, "students", "s1"), true)
  assertState(true, true, 3, 0, 0)
})

test("batch3.7 group2: restoring a student-deleted lesson also restores its income", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }],
    lessons: [{ id: "l1", studentId: "s1", confirmed: true }],
    income: [{ id: "i1", lessonId: "l1", studentId: "s1", type: "lesson", amount: 100 }]
  })

  assert.equal(store.softDelete(data, "students", "s1", 123), true)
  assert.equal(store.restoreLessonRecord(data, "l1"), true)
  assert.equal(data.lessons[0].isDeleted, false)
  assert.equal(data.income[0].isDeleted, false)
  assert.equal(data.income[0].deletedWithStudentId, null)
  assert.equal(store.netIncome(data), 100)
})

test("batch3 group2: manual makeup completion removes planned makeup but confirmation does not", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 1, consumed: 0 }],
    schedule: [
      { id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-09", start: "18:00", end: "19:00", status: "planned", makeupForLeaveId: "lv1" },
      { id: "p2", studentId: "s1", status: "planned", makeupForLeaveId: "lv2" }
    ],
    leaves: [
      { id: "lv1", makeupScheduleId: "p1" },
      { id: "lv2", makeupScheduleId: "p2" }
    ]
  })

  assert.equal(store.confirmLesson(data, "p1").ok, true)
  assert.equal(data.schedule[0].status, "completed")
  assert.equal(data.schedule[0].isDeleted, undefined)
  assert.equal(store.markMakeupCompleted(data, "lv2"), true)
  assert.equal(data.schedule[1].isDeleted, true)
})

test("batch3 group2: deleteBatch skips completed and already-deleted schedule items", () => {
  const data = dataWith({
    schedule: [
      { id: "p1", batchId: "b1", status: "planned" },
      { id: "p2", batchId: "b1", status: "completed" },
      { id: "p3", batchId: "b1", status: "planned", isDeleted: true },
      { id: "p4", batchId: "b2", status: "planned" }
    ]
  })

  assert.equal(store.deleteBatch(data, "b1"), 1)
  assert.equal(data.schedule[0].isDeleted, true)
  assert.equal(data.schedule[1].isDeleted, undefined)
  assert.equal(data.schedule[2].isDeleted, true)
  assert.equal(data.schedule[3].isDeleted, undefined)
})

test("batch3 group3: run-out forecast estimates about 70 days for ten hours at one lesson per week", () => {
  const today = store.localDate()
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 10 }],
    lessons: [1, 2, 3, 4].map((week) => ({
      id: "l" + week,
      studentId: "s1",
      confirmed: true,
      date: store.addDays(today, -7 * week)
    }))
  })

  const forecast = store.predictRunOut(data.students[0], data)
  assert.equal(forecast.perWeek, 1)
  assert.equal(forecast.daysLeft, 70)
})

test("batch3 group3: deleted confirmed lessons do not affect recent frequency", () => {
  const today = store.localDate()
  const data = dataWith({
    lessons: [
      { id: "active", studentId: "s1", confirmed: true, date: store.addDays(today, -7) },
      { id: "deleted", studentId: "s1", confirmed: true, date: store.addDays(today, -8), isDeleted: true },
      { id: "deleted-date", studentId: "s1", confirmed: true, date: store.addDays(today, -9), deletedAt: Date.now() }
    ]
  })

  assert.equal(store.weeklyFrequency("s1", data), 0.25)
})

test("batch3 group3: second group student uses scheduled history and only near planned future lessons", () => {
  const today = store.localDate()
  const recentData = dataWith({
    schedule: [
      { id: "recent-group", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, -7), status: "planned" },
      { id: "deleted-recent", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, -8), status: "planned", isDeleted: true }
    ]
  })
  assert.equal(store.weeklyFrequency("s2", recentData), 0.25)

  const futureData = dataWith({
    schedule: [
      { id: "future-1", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, 7), status: "planned" },
      { id: "future-2", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, 14), status: "planned" },
      { id: "deleted", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, 21), status: "planned", isDeleted: true },
      { id: "cancelled", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, 21), status: "cancelled" },
      { id: "future-boundary", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, 28), status: "planned" },
      { id: "outside", studentId: "s1", studentIds: ["s1", "s2"], date: store.addDays(today, 29), status: "planned" }
    ]
  })

  assert.equal(store.weeklyFrequency("s2", futureData), 0.75)
})

test("batch3 group4: storage read errors return fresh empty data without writing", () => {
  const previousWx = global.wx
  const writes = []
  try {
    global.wx = {
      getStorageSync() { throw new Error("storage unavailable") },
      setStorageSync(key, value) { writes.push({ key: key, value: value }) }
    }
    const first = store.getData()
    const second = store.getData()
    assert.deepEqual(first, store.emptyData())
    assert.notEqual(first, second)
    assert.equal(writes.length, 0)

    global.wx = {
      getStorageSync() { return undefined },
      setStorageSync(key, value) { writes.push({ key: key, value: value }) }
    }
    store.getData()
    assert.ok(writes.some(item => item.key === STORAGE_KEY))
  } finally {
    global.wx = previousWx
  }
})

test("batch3.5 group A: failed or corrupt storage reads prevent updateData from overwriting data", () => {
  const previousWx = global.wx
  for (const value of ["throw", "corrupt"]) {
    const writes = []
    const original = { students: [{ id: "kept", name: "保留" }] }
    global.wx = {
      getStorageSync() {
        if (value === "throw") throw new Error("storage unavailable")
        return "corrupt"
      },
      setStorageSync(key, next) { writes.push({ key: key, value: next }) }
    }
    try {
      store.updateData(data => { data.students.push({ id: "new" }) })
      if (value === "throw") {
        assert.equal(writes.length, 0)
      } else {
        assert.deepEqual(writes, [{ key: STORAGE_KEY + "-corrupt-backup", value: "corrupt" }])
        assert.equal(writes.some(item => item.key === STORAGE_KEY), false)
      }
      assert.deepEqual(original.students, [{ id: "kept", name: "保留" }])
    } finally {
      global.wx = previousWx
    }
  }
})

test("batch3.7 group3: importing a backup replaces corrupt storage and preserves its payload", () => {
  const previousWx = global.wx
  const storage = new Map([[STORAGE_KEY, "damaged-payload"]])
  global.wx = {
    getStorageSync(key) { return storage.get(key) },
    setStorageSync(key, value) { storage.set(key, value) }
  }
  try {
    store.getData()
    assert.equal(storage.get(STORAGE_KEY + "-corrupt-backup"), "damaged-payload")

    const backup = dataWith({ students: [{ id: "restored", name: "恢复学生" }] })
    const imported = store.importData({ data: backup })
    store.saveData(imported)
    assert.equal(storage.get(STORAGE_KEY).students[0].id, "restored")
    assert.equal(store.getData().students[0].id, "restored")
  } finally {
    global.wx = previousWx
  }
})

test("batch3.5 group A: empty storage initializes and cloud merge keeps local fields", async () => {
  const previousWx = global.wx
  const writes = []
  global.wx = {
    getStorageSync() { return "" },
    setStorageSync(key, value) { writes.push({ key: key, value: value }) }
  }
  try {
    store.getData()
    assert.ok(writes.some(item => item.key === STORAGE_KEY))
  } finally {
    global.wx = previousWx
  }

  assert.deepEqual(cloud.mergeRecords(
    [{ id: "same", name: "local", localOnly: true }],
    [{ id: "same", name: "cloud", cloudOnly: true }, { id: "cloud-only" }]
  ), [
    { id: "same", name: "local", cloudOnly: true, localOnly: true },
    { id: "cloud-only" }
  ])
})

test("batch3.7 group1: cloud sync reads all 55 rows in pages capped at 20", async () => {
  const students = Array.from({ length: 55 }, (_, index) => ({ id: "s" + index }))
  const inputData = dataWith({ students: [] })
  const outcome = await mockCloudSync({
    inputData: inputData,
    storedData: inputData,
    cloudRows: { students: students }
  })

  assert.deepEqual(outcome.result, { ok: true })
  assert.equal(outcome.storedData.students.length, 55)
  assert.deepEqual(outcome.reads.filter(item => item.collection === "students").map(item => item.offset), [0, 20, 40])
  assert.ok(outcome.reads.every(item => item.limit === 20))
})

test("batch3 group4: cloud sync collections match every emptyData collection", () => {
  assert.equal(cloud.SYNC_COLLECTIONS.length, 9)
  assert.deepEqual(cloud.SYNC_COLLECTIONS.slice().sort(), Object.keys(store.emptyData()).sort())
})

test("batch3 group4: sync treats missing cloud collections as empty", async () => {
  const inputData = store.emptyData()
  for (const missingCollectionSynchronously of [false, true]) {
    const outcome = await mockCloudSync({
      inputData: inputData,
      storedData: inputData,
      missingCollection: "exams",
      missingCollectionSynchronously: missingCollectionSynchronously
    })
    assert.deepEqual(outcome.result, { ok: true })
    assert.equal(outcome.localWrites.length, 1)
  }
})

test("batch3 group4: sync remerges cloud data with the latest local records", async () => {
  const inputData = dataWith({ students: [{ id: "s1", name: "sync start", remaining: 4 }] })
  const latestData = dataWith({
    students: [
      { id: "s1", name: "latest local", remaining: 3 },
      { id: "s2", name: "local-only", remaining: 2 }
    ]
  })
  const outcome = await mockCloudSync({
    inputData: inputData,
    storedData: inputData,
    latestData: latestData,
    cloudRows: { students: [{ id: "s1", name: "stale cloud", remaining: 1 }, { id: "s3", name: "cloud-only" }] }
  })

  assert.deepEqual(outcome.result, { ok: true })
  assert.equal(outcome.storedData.students.find(item => item.id === "s1").name, "latest local")
  assert.equal(outcome.storedData.students.find(item => item.id === "s1").remaining, 3)
  assert.ok(outcome.storedData.students.some(item => item.id === "s2"))
  assert.ok(outcome.storedData.students.some(item => item.id === "s3"))
})

test("batch3 group4: failed local reread skips sync writeback", async () => {
  const inputData = dataWith({ students: [{ id: "s1", name: "小明" }] })
  const outcome = await mockCloudSync({
    inputData: inputData,
    storedData: inputData,
    failStorageRead: true
  })

  assert.deepEqual(outcome.result, { ok: false, reason: "local-read-failed" })
  assert.equal(outcome.localWrites.length, 0)
  assert.ok(outcome.uploaded.length > 0)
})

test("batch3 group5: timer source helper only accepts the configured timer event", () => {
  assert.equal(reminderUtils.isTimerTrigger({ Type: "Timer", TriggerName: "send-reminders-daily" }), true)
  assert.equal(reminderUtils.isTimerTrigger({ TriggerName: "send-reminders-daily" }), false)
  assert.equal(reminderUtils.isTimerTrigger({ Type: "Timer", TriggerName: "other-trigger" }), false)
  assert.equal(reminderUtils.isTimerTrigger({}), false)
})

test("batch3 group5: ordinary cloud-function calls cannot send reminders", async () => {
  resetFakeReminderCloud()
  fakeReminderCloud.docs.set("settings/subscription", { tomorrowTemplateId: "T-tomorrow" })
  fakeReminderCloud.docs.set("subscribers/sub-1", { openid: "sub-1" })

  const result = await sendReminders.main(
    { Type: "Timer", TriggerName: "send-reminders-daily" },
    { wxContext: { SOURCE: "wx_trigger" } }
  )
  assert.deepEqual(result, { ok: false, reason: "unknown-source" })
  assert.equal(fakeReminderCloud.sends.length, 0)
})

test("batch3 group5: timer sends retain behavior, skip deleted renewals, and date them today", async () => {
  resetFakeReminderCloud()
  fakeReminderCloud.wxContext = { SOURCE: "wx_trigger" }
  fakeReminderCloud.docs.set("settings/subscription", { tomorrowTemplateId: "T-tomorrow", renewalTemplateId: "T-renewal" })
  fakeReminderCloud.docs.set("subscribers/sub-1", { openid: "sub-1" })
  fakeReminderCloud.docs.set("subscribers/sub-2", { openid: "sub-2" })
  fakeReminderCloud.docs.set("schedule/p1", {
    id: "p1",
    date: "2026-01-03",
    start: "09:00",
    studentName: "小明",
    status: "planned"
  })
  fakeReminderCloud.docs.set("schedule/p2", { id: "p2", date: "2026-01-03", status: "cancelled" })
  fakeReminderCloud.docs.set("schedule/p3", { id: "p3", date: "2026-01-03", status: "leave" })
  fakeReminderCloud.docs.set("schedule/p4", { id: "p4", date: "2026-01-03", status: "completed" })
  fakeReminderCloud.docs.set("schedule/p5", { id: "p5", date: "2026-01-03", status: "planned", deletedAt: 123 })
  fakeReminderCloud.docs.set("students/s1", { id: "s1", name: "有效学生", status: "active", remaining: 2, renewalDate: "2026-01-10" })
  fakeReminderCloud.docs.set("students/s2", { id: "s2", name: "已软删学生", status: "active", remaining: 1, isDeleted: true })
  fakeReminderCloud.docs.set("students/s3", { id: "s3", name: "旧删除字段", status: "active", remaining: 1, deletedAt: 123 })
  fakeReminderCloud.docs.set("students/s4", { id: "s4", name: "空删除时间学生", status: "active", remaining: 1, deletedAt: "" })

  const realNow = Date.now
  Date.now = function () { return Date.parse("2026-01-02T18:00:00+08:00") }
  try {
    const result = await sendReminders.main({ Type: "Timer", TriggerName: "send-reminders-daily" }, {})
    assert.equal(result.ok, true)
    assert.equal(result.tomorrowCount, 1)
    assert.equal(result.renewalCount, 1)
    assert.equal(result.courseResult.sent, 2)
    assert.equal(result.renewalResult.sent, 2)
    const renewalMessages = fakeReminderCloud.sends.filter(item => item.templateId === "T-renewal")
    assert.equal(renewalMessages.length, 2)
    assert.ok(renewalMessages.every(item => item.data.thing1.value === "有效学生"))
    assert.ok(renewalMessages.every(item => item.data.date3.value === "2026-01-02"))
  } finally {
    Date.now = realNow
  }
})

test("batch3 group5: no tomorrow schedule skips the course broadcast", async () => {
  resetFakeReminderCloud()
  fakeReminderCloud.wxContext = { SOURCE: "wx_trigger" }
  fakeReminderCloud.docs.set("settings/subscription", { tomorrowTemplateId: "T-tomorrow" })
  fakeReminderCloud.docs.set("subscribers/sub-1", { openid: "sub-1" })

  const realNow = Date.now
  Date.now = function () { return Date.parse("2026-01-02T18:00:00+08:00") }
  try {
    const result = await sendReminders.main({ Type: "Timer", TriggerName: "send-reminders-daily" }, {})
    assert.equal(result.courseResult.sent, 0)
    assert.equal(result.courseResult.skipped, "no-schedule")
    assert.equal(fakeReminderCloud.sends.length, 0)
  } finally {
    Date.now = realNow
  }
})

test("batch3.5 group E: register uses trusted WX context and empty renewals skip subscriber sending", async () => {
  resetFakeReminderCloud()
  fakeReminderCloud.wxContext = { OPENID: "trusted-openid", SOURCE: "wx_client" }
  fakeReminderCloud.docs.set("settings/subscription", { renewalTemplateId: "T-renewal" })
  fakeReminderCloud.docs.set("subscribers/sub-1", { openid: "sub-1" })

  const registered = await sendReminders.main({ action: "register", tomorrowTemplateId: "T-tomorrow" }, {
    wxContext: { OPENID: "untrusted-openid" }
  })
  assert.deepEqual(registered, { ok: true, openid: "trusted-openid", settingsSaved: true })
  assert.equal(fakeReminderCloud.docs.get("subscribers/trusted-openid").openid, "trusted-openid")

  fakeReminderCloud.wxContext = { SOURCE: "wx_trigger" }
  const realNow = Date.now
  Date.now = function () { return Date.parse("2026-01-02T18:00:00+08:00") }
  try {
    const result = await sendReminders.main({ Type: "Timer", TriggerName: "send-reminders-daily" }, {})
    assert.equal(result.renewalCount, 0)
    assert.deepEqual(result.renewalResult, { sent: 0, skipped: "no-renewals" })
    assert.equal(fakeReminderCloud.stats.subscriberListReads, 0)
  } finally {
    Date.now = realNow
  }
})

test("batch3.6 group1: settings read failure saves subscriber without overwriting global settings", async () => {
  resetFakeReminderCloud()
  fakeReminderCloud.wxContext = { OPENID: "trusted-openid" }
  fakeReminderCloud.docs.set("settings/subscription", { tomorrowTemplateId: "T-existing" })
  fakeReminderCloud.stats.settingsReadFails = true
  const originalError = console.error
  console.error = function () {}
  try {
    const result = await sendReminders.main({
      action: "register",
      renewalTemplateId: "T-new"
    }, {})
    assert.deepEqual(result, { ok: true, openid: "trusted-openid", settingsSaved: false })
  } finally {
    console.error = originalError
  }
  assert.equal(fakeReminderCloud.docs.get("subscribers/trusted-openid").openid, "trusted-openid")
  assert.deepEqual(fakeReminderCloud.docs.get("settings/subscription"), { tomorrowTemplateId: "T-existing" })
  assert.equal(fakeReminderCloud.stats.settingsSetCalls, 0)
})

test("batch3.6 group1: manually completed makeup remains frozen after restoring its schedule", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 3, consumed: 0 }],
    schedule: [
      leaveSchedule(),
      { id: "makeup", studentId: "s1", studentName: "小明", date: "2026-12-16", start: "18:00", end: "19:00", status: "planned", makeupForLeaveId: "lv1" }
    ],
    leaves: [{ id: "lv1", studentId: "s1", scheduleId: "p1", makeupScheduleId: "makeup", makeupStatus: "pending", processingStatus: "pendingMakeup" }]
  })

  assert.equal(store.markMakeupCompleted(data, "lv1"), true)
  assert.equal(store.restoreRecord(data, "schedule", "makeup"), true)
  const before = copy(data)
  assert.deepEqual(store.confirmLesson(data, "makeup"), { ok: false, message: "该补课已作废" })
  assert.equal(data.students[0].remaining, before.students[0].remaining)
  assert.equal(data.students[0].consumed, before.students[0].consumed)
  assert.deepEqual(data.income, before.income)
  assert.deepEqual(data.lessons, before.lessons)
})

test("batch3.6 group1: manually completed leave cannot be changed to a refund", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 100 }],
    schedule: [
      leaveSchedule(),
      { id: "makeup", studentId: "s1", date: "2026-12-16", start: "18:00", end: "19:00", status: "planned", makeupForLeaveId: "lv1" }
    ],
    leaves: [{ id: "lv1", studentId: "s1", scheduleId: "p1", makeupScheduleId: "makeup", makeupStatus: "pending", processingStatus: "pendingMakeup" }]
  })

  assert.equal(store.markMakeupCompleted(data, "lv1"), true)
  const before = copy(data)
  assert.deepEqual(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 100 }), {
    ok: false,
    message: "补课已上完，不能再改处理方式"
  })
  assert.deepEqual(data, before)
})

test("batch3 group6: selecting an empty calendar cell leaves the schedule unchanged", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  let updates = 0
  const context = {
    setData() { updates += 1 },
    refreshLessons() { updates += 1 },
    refreshCalendar() { updates += 1 }
  }

  page.selectDate.call(context, { currentTarget: { dataset: { date: "" } } })
  assert.equal(updates, 0)
})

test("batch3 group6: deleting one group student keeps the other student's lessons and schedule", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }, { id: "s2", name: "小红" }],
    lessons: [
      { id: "l1", studentId: "s1", studentIds: ["s1", "s2"] },
      { id: "l2", studentId: "s2", studentIds: ["s1", "s2"] }
    ],
    income: [
      { id: "i1", studentId: "s1", lessonId: "l1", type: "lesson" },
      { id: "i2", studentId: "s2", lessonId: "l2", type: "lesson" }
    ],
    schedule: [{
      id: "p1",
      studentId: "s1",
      studentName: "小明",
      studentIds: ["s1", "s2"],
      studentNames: ["小明", "小红"],
      studentPrices: { s1: 200, s2: 150 },
      price: 200
    }]
  })

  assert.equal(store.softDelete(data, "students", "s1", 123), true)
  assert.equal(data.lessons.find(item => item.id === "l1").isDeleted, true)
  assert.equal(data.lessons.find(item => item.id === "l2").isDeleted, undefined)
  assert.equal(data.income.find(item => item.id === "i1").isDeleted, true)
  assert.equal(data.income.find(item => item.id === "i2").isDeleted, undefined)
  assert.equal(data.schedule[0].isDeleted, undefined)
  assert.deepEqual(data.schedule[0].studentIds, ["s2"])
  assert.deepEqual(data.schedule[0].studentNames, ["小红"])
  assert.deepEqual(data.schedule[0].studentPrices, { s2: 150 })
  assert.equal(data.schedule[0].studentId, "s2")
  assert.equal(data.schedule[0].studentName, "小红")
})

test("batch3.6 group2: restoring a deleted group member restores schedule order, prices, and primary student", () => {
  const data = dataWith({
    students: [
      { id: "s1", name: "小明", price: 200 },
      { id: "s2", name: "小红", price: 150 }
    ],
    schedule: [{
      id: "p1",
      studentId: "s1",
      studentName: "小明",
      studentIds: ["s1", "s2"],
      studentNames: ["小明", "小红"],
      studentPrices: { s1: 200, s2: 150 },
      price: 200
    }]
  })

  assert.equal(store.softDelete(data, "students", "s1", 123), true)
  assert.deepEqual(data.schedule[0].studentIds, ["s2"])
  assert.deepEqual(data.schedule[0].removedMembers, [{
    studentId: "s1",
    studentName: "小明",
    price: 200,
    wasPrimaryStudent: true,
    index: 0
  }])
  assert.equal(store.restoreRecord(data, "students", "s1"), true)
  assert.deepEqual(data.schedule[0].studentIds, ["s1", "s2"])
  assert.deepEqual(data.schedule[0].studentNames, ["小明", "小红"])
  assert.deepEqual(data.schedule[0].studentPrices, { s1: 200, s2: 150 })
  assert.equal(data.schedule[0].studentId, "s1")
  assert.equal(data.schedule[0].studentName, "小明")
  assert.equal(data.schedule[0].price, 200)
  assert.deepEqual(data.schedule[0].removedMembers, [])
})

test("batch3.6 group2: restoring a student restores a schedule deleted when its group became empty", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 200 }],
    schedule: [{
      id: "p1",
      studentId: "s1",
      studentName: "小明",
      studentIds: ["s1"],
      studentNames: ["小明"],
      studentPrices: { s1: 200 },
      price: 200
    }]
  })

  assert.equal(store.softDelete(data, "students", "s1", 123), true)
  assert.equal(data.schedule[0].isDeleted, true)
  assert.equal(store.restoreRecord(data, "students", "s1"), true)
  assert.equal(data.schedule[0].isDeleted, false)
  assert.deepEqual(data.schedule[0].studentIds, ["s1"])
  assert.deepEqual(data.schedule[0].studentNames, ["小明"])
  assert.deepEqual(data.schedule[0].studentPrices, { s1: 200 })
  assert.equal(data.schedule[0].studentId, "s1")
})

test("batch3.7 group2: deleting a student leaves completed group schedules unchanged", () => {
  const completed = {
    id: "p1",
    studentId: "s1",
    studentName: "小明",
    studentIds: ["s1", "s2"],
    studentNames: ["小明", "小红"],
    studentPrices: { s1: 200, s2: 150 },
    price: 200,
    status: "completed"
  }
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }, { id: "s2", name: "小红" }],
    schedule: [copy(completed)]
  })

  assert.equal(store.softDelete(data, "students", "s1", 123), true)
  assert.deepEqual(data.schedule[0], completed)
})

test("batch3.6 group2: refund income restores only while its leave still points to it", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 100 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 100 }).ok, true)
  const refund = data.income.find(item => item.id === data.leaves[0].refundIncomeId)

  assert.equal(store.softDelete(data, "income", refund.id), true)
  assert.equal(store.restoreRecord(data, "income", refund.id), true)
  assert.equal(refund.isDeleted, false)

  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  assert.equal(refund.isDeleted, true)
  assert.equal(data.leaves[0].refundIncomeId, null)
  assert.equal(store.restoreRecord(data, "income", refund.id), false)
  assert.equal(refund.isDeleted, true)
})

test("batch3.5 group B: completed makeup cannot be reprocessed", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 2, price: 100 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  const makeup = data.schedule.find(item => item.makeupForLeaveId)
  assert.equal(store.confirmLesson(data, makeup.id).ok, true)

  for (const [method, options] of [
    ["refund", { refundAmount: 100 }],
    ["cancel", {}],
    ["makeup", { makeupDate: "2026-12-23" }]
  ]) {
    const before = copy(data)
    const result = store.applyLeaveHandling(data, "p1", method, options)
    assert.deepEqual(result, { ok: false, message: "补课已上完，不能再改处理方式" })
    assert.deepEqual(data, before)
  }
})

test("batch3.5 group B: cancel then makeup creates a new pending todo and schedule", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 100 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "cancel", {}).ok, true)
  assert.equal(data.leaves[0].makeupStatus, "completed")

  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  assert.equal(store.listMakeupTodos(data).length, 1)
  assert.ok(data.schedule.some(item => item.makeupForLeaveId === data.leaves[0].id && item.status === "planned"))
})

test("batch3.5 group B: restored refunded makeup cannot be confirmed", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 4, price: 100 }],
    schedule: [leaveSchedule()]
  })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-16" }).ok, true)
  const makeup = data.schedule.find(item => item.makeupForLeaveId)
  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 100 }).ok, true)
  assert.equal(store.restoreRecord(data, "schedule", makeup.id), true)
  const remaining = data.students[0].remaining
  const consumed = data.students[0].consumed

  assert.deepEqual(store.confirmLesson(data, makeup.id), { ok: false, message: "该补课已作废" })
  assert.equal(data.students[0].remaining, remaining)
  assert.equal(data.students[0].consumed, consumed)
  assert.equal(data.lessons.length, 0)
})

test("batch3.5 group B: student cascade and restore preserve confirmed lesson balance until separate deletion", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", remaining: 4, consumed: 0 }],
    schedule: [{
      id: "p1",
      studentId: "s1",
      studentName: "小明",
      date: "2026-12-12",
      start: "18:00",
      end: "19:00",
      status: "planned"
    }]
  })
  assert.equal(store.confirmLesson(data, "p1").ok, true)
  const confirmedLessonId = data.lessons[0].id
  assert.equal(data.students[0].remaining, 3)
  assert.equal(data.students[0].consumed, 1)

  assert.equal(store.softDelete(data, "students", "s1"), true)
  assert.equal(data.students[0].remaining, 3)
  assert.equal(data.students[0].consumed, 1)
  assert.equal(store.restoreRecord(data, "students", "s1"), true)
  assert.equal(data.students[0].remaining, 3)
  assert.equal(data.students[0].consumed, 1)

  assert.equal(store.softDeleteLesson(data, confirmedLessonId), true)
  assert.equal(data.students[0].remaining, 4)
  assert.equal(data.students[0].consumed, 0)
})

test("batch3.5 group D: deleting and restoring a lesson also removes and restores its lesson income", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }],
    lessons: [{ id: "l1", studentId: "s1", confirmed: true, date: "2026-12-10" }],
    income: [{ id: "i1", lessonId: "l1", studentId: "s1", type: "lesson", amount: 100, date: "2026-12-10" }]
  })

  assert.deepEqual(store.monthlyStatement(data, "2026-12"), {
    month: "2026-12",
    lessons: 1,
    total: 100,
    byStudent: [{ name: "小明", lessons: 1, amount: 100 }]
  })
  assert.equal(store.softDeleteLesson(data, "l1"), true)
  assert.equal(data.income[0].isDeleted, true)
  assert.equal(store.monthlyStatement(data, "2026-12").lessons, 0)
  assert.equal(store.monthlyStatement(data, "2026-12").total, 0)

  assert.equal(store.restoreLessonRecord(data, "l1"), true)
  assert.equal(data.income[0].isDeleted, false)
  assert.equal(store.monthlyStatement(data, "2026-12").lessons, 1)
  assert.equal(store.monthlyStatement(data, "2026-12").total, 100)
})

test("batch3.5 group D: deleted records are excluded from dashboard and leave statistics", () => {
  const data = dataWith({
    students: [
      { id: "s1", status: "active", remaining: 2, createdAt: "2026-12-01" },
      { id: "s2", status: "active", remaining: 1, createdAt: "2026-12-02", isDeleted: true }
    ],
    lessons: [
      { id: "l1", studentId: "s1", confirmed: true, date: "2026-12-10" },
      { id: "l2", studentId: "s1", confirmed: true, date: "2026-12-11", deletedAt: 123 }
    ],
    leaves: [
      { id: "lv1", studentId: "s1" },
      { id: "lv2", studentId: "s1", isDeleted: true }
    ]
  })

  const dashboard = store.dashboardStats(data, "2026-12")
  assert.equal(dashboard.activeCount, 1)
  assert.equal(dashboard.newCount, 1)
  assert.equal(dashboard.renewalCount, 1)
  assert.equal(dashboard.series.find(item => item.month === "2026-12").lessons, 1)
  assert.deepEqual(store.leaveStats("s1", data), { leaveCount: 1, attended: 1, total: 2, rate: 50 })
})

test("batch3.5 group F: weekly frequency ignores future lessons and past leave or cancelled schedules", () => {
  const today = store.localDate()
  const data = dataWith({
    lessons: [{ id: "future", studentId: "s1", confirmed: true, date: store.addDays(today, 1) }],
    schedule: [
      { id: "completed", studentId: "s1", date: store.addDays(today, -7), status: "completed" },
      { id: "planned", studentId: "s1", date: store.addDays(today, -14), status: "planned" },
      { id: "leave", studentId: "s1", date: store.addDays(today, -21), status: "leave" },
      { id: "cancelled", studentId: "s1", date: store.addDays(today, -28), status: "cancelled" }
    ]
  })

  assert.equal(store.weeklyFrequency("s1", data), 0.5)
  assert.equal(store.weeklyFrequency("s2", dataWith({
    lessons: [{ id: "future-only", studentId: "s2", confirmed: true, date: store.addDays(today, 1) }]
  })), 0)
})

test("batch3.5 group F: refund income prefers the student's current name", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "学生当前名" }],
    schedule: [{ id: "p1", studentId: "s1", studentName: "旧排课名", date: "2026-12-10" }]
  })

  assert.equal(store.applyLeaveHandling(data, "p1", "refund", { refundAmount: 100 }).ok, true)
  assert.equal(data.income[0].studentName, "学生当前名")
})

test("batch3.5 group F: weekly repeat is capped at 52 weeks", () => {
  const data = dataWith({ schedule: [] })
  const result = store.generateWeekly(data, {
    studentId: "s1",
    weekdays: [1],
    weeks: 200,
    startDate: "2026-12-07",
    start: "18:00",
    end: "19:00"
  })

  assert.equal(result.created.length, 52)
  assert.equal(result.created[51].date, store.addDays("2026-12-07", 51 * 7))
})

test("batch3.5 group F: schedule form resets repeat options and clears makeup todos", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const opened = {}
  page.openForm.call({
    data: { students: [{ id: "s1" }], selectedDate: "2026-12-12" },
    setData(changes) { Object.assign(opened, changes) },
    refreshLowWarning() {}
  })
  assert.equal(opened.repeatWeekly, false)
  assert.equal(opened.repeatWeeks, 8)
  assert.equal(opened.repeatUntil, "")

  const previous = { getApp: global.getApp }
  const app = { makeupTodo: { leaveId: "lv1" } }
  global.getApp = function () { return app }
  try {
    page.closeForm.call({ setData(changes) { Object.assign(opened, changes) } })
  } finally {
    global.getApp = previous.getApp
  }
  assert.equal(opened.showForm, false)
  assert.equal(opened.repeatWeekly, false)
  assert.equal(opened.repeatWeeks, 8)
  assert.equal(opened.repeatUntil, "")
  assert.equal(opened.topic, "")
  assert.equal(app.makeupTodo, null)
})

test("batch3.7 group1: makeup todo ignores stale repeat and topic form state", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 100, status: "active" }],
    schedule: [{
      id: "source",
      studentId: "s1",
      date: "2026-12-10",
      start: "18:00",
      end: "19:00",
      status: "leave"
    }],
    leaves: [{ id: "lv1", scheduleId: "source", studentId: "s1", date: "2026-12-10" }]
  })
  const previous = {
    getData: store.getData,
    saveData: store.saveData,
    makeId: store.makeId,
    visibleStudents: store.visibleStudents,
    lastLessonDate: store.lastLessonDate,
    getApp: global.getApp,
    getCurrentPages: global.getCurrentPages,
    wx: global.wx
  }
  const app = { makeupTodo: null }
  store.getData = function () { return data }
  store.saveData = function () { return data }
  store.makeId = function () { return "makeup-created" }
  store.visibleStudents = function (input) { return input.students }
  store.lastLessonDate = function () { return "" }
  global.getApp = function () { return app }
  global.getCurrentPages = function () {
    return [{ selectComponent() { return { show() {} } } }]
  }
  global.wx = {}
  const context = {
    data: { students: data.students, selectedDate: "2026-12-12" },
    setData(changes) { Object.assign(this.data, changes) },
    refreshFilteredStudents() {},
    refreshLessons() {},
    refreshCalendar() {},
    refreshLowWarning() {}
  }
  try {
    page.openForm.call(context)
    page.toggleRepeat.call(context, { detail: { value: true } })
    page.inputTopic.call(context, { detail: { value: "旧主题" } })
    page.closeForm.call(context)
    app.makeupTodo = { leaveId: "lv1", studentId: "s1", date: "2026-12-16" }
    page.onShow.call(context)

    assert.equal(context.data.repeatWeekly, false)
    assert.equal(context.data.repeatWeeks, 8)
    assert.equal(context.data.repeatUntil, "")
    assert.equal(context.data.topic, "")
    page.addLesson.call(context)
  } finally {
    store.getData = previous.getData
    store.saveData = previous.saveData
    store.makeId = previous.makeId
    store.visibleStudents = previous.visibleStudents
    store.lastLessonDate = previous.lastLessonDate
    global.getApp = previous.getApp
    global.getCurrentPages = previous.getCurrentPages
    global.wx = previous.wx
  }

  const makeup = data.schedule.filter(item => item.makeupForLeaveId === "lv1")
  assert.equal(makeup.length, 1)
  assert.equal(makeup[0].id, "makeup-created")
  assert.equal(app.makeupTodo, null)
  assert.equal(data.leaves[0].makeupScheduleId, "makeup-created")
})

test("batch3.5 group F: repeat submission resets options and clears makeup todos", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const previous = { updateData: store.updateData, getApp: global.getApp, wx: global.wx }
  const app = { makeupTodo: { leaveId: "lv1" } }
  const changes = {}
  store.updateData = update => update(dataWith({ schedule: [] }))
  global.getApp = function () { return app }
  global.wx = { showModal() {} }
  try {
    page.addLesson.call({
      data: {
        selectedStudentIds: ["s1"],
        students: [{ id: "s1", name: "小明", price: 100 }],
        formDate: "2026-12-07",
        start: "18:00",
        end: "19:00",
        topic: "",
        repeatWeekly: true,
        repeatWeekdays: [1],
        repeatWeeks: 8,
        repeatUntil: ""
      },
      setData(next) { Object.assign(changes, next) },
      refreshLessons() {},
      refreshCalendar() {}
    })
  } finally {
    store.updateData = previous.updateData
    global.getApp = previous.getApp
    global.wx = previous.wx
  }

  assert.equal(changes.repeatWeekly, false)
  assert.equal(changes.repeatWeeks, 8)
  assert.equal(changes.repeatUntil, "")
  assert.equal(changes.showForm, false)
  assert.equal(app.makeupTodo, null)
})

test("batch3.5 group F: makeup todo replaces its old schedule and ignores deleted overlaps", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 100 }],
    schedule: [
      { id: "old-makeup", studentId: "s1", studentName: "小明", date: "2026-12-16", start: "18:00", end: "19:00", status: "planned", makeupForLeaveId: "lv1" },
      { id: "stale", date: "2026-12-16", start: "18:00", end: "19:00", status: "planned", deletedAt: 123 },
      { id: "source", studentId: "s1", studentName: "小明", date: "2026-12-10", start: "18:00", end: "19:00", status: "leave" }
    ],
    leaves: [{ id: "lv1", studentId: "s1", scheduleId: "source", makeupScheduleId: "old-makeup" }]
  })
  const previous = {
    getData: store.getData,
    saveData: store.saveData,
    getApp: global.getApp,
    getCurrentPages: global.getCurrentPages,
    wx: global.wx
  }
  const app = { makeupTodo: { leaveId: "lv1", studentId: "s1", date: "2026-12-16" } }
  const formChanges = {}
  store.getData = function () { return data }
  store.saveData = function () { return data }
  global.getApp = function () { return app }
  global.getCurrentPages = function () { return [{ selectComponent() { return { show() {} } } }] }
  global.wx = { showModal() {} }
  try {
    page.addLesson.call({
      data: {
        selectedStudentIds: ["s1"],
        students: data.students,
        formDate: "2026-12-16",
        start: "18:00",
        end: "19:00",
        topic: "",
        repeatWeekly: false
      },
      setData(changes) { Object.assign(formChanges, changes) },
      refreshLessons() {},
      refreshCalendar() {}
    })
  } finally {
    store.getData = previous.getData
    store.saveData = previous.saveData
    global.getApp = previous.getApp
    global.getCurrentPages = previous.getCurrentPages
    global.wx = previous.wx
  }

  assert.equal(data.schedule.find(item => item.id === "old-makeup").isDeleted, true)
  assert.equal(data.leaves[0].makeupScheduleId, data.schedule[0].id)
  assert.notEqual(data.leaves[0].makeupScheduleId, "old-makeup")
  assert.equal(app.makeupTodo, null)
  assert.equal(formChanges.repeatWeekly, false)
  assert.equal(formChanges.repeatWeeks, 8)
  assert.equal(formChanges.repeatUntil, "")
})

test("batch3.5 group F: batch deletion prompt counts only deletable schedule rows", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const previous = { getData: store.getData, wx: global.wx }
  store.getData = function () {
    return dataWith({
      schedule: [
        { id: "planned", batchId: "b1", status: "planned" },
        { id: "completed", batchId: "b1", status: "completed" },
        { id: "deleted", batchId: "b1", status: "planned", deletedAt: 123 }
      ]
    })
  }
  let prompt
  global.wx = { showModal(options) { prompt = options } }
  try {
    page.deleteBatch.call({}, { currentTarget: { dataset: { batch: "b1" } } })
  } finally {
    store.getData = previous.getData
    global.wx = previous.wx
  }
  assert.match(prompt.content, /1 节课/)
})

test("batch3 group6: dashboard charts use a fixed light Tencent-blue and gray-blue palette", () => {
  const page = loadPageDefinition("../pages/dashboard/index.js")
  const previousWx = global.wx
  const strokeStyles = []
  const fillStyles = []
  const context = {
    setStrokeStyle(color) { strokeStyles.push(color) },
    setFillStyle(color) { fillStyles.push(color) },
    setLineWidth() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    arc() {},
    fill() {},
    setFontSize() {},
    setTextAlign() {},
    fillText() {},
    fillRect() {},
    draw() {}
  }
  global.wx = {
    getSystemInfoSync() { return { windowWidth: 375 } },
    createCanvasContext() { return context }
  }
  try {
    page.drawCharts.call({ data: { series: [{ month: "2026-01", income: 100, lessons: 1 }] } })
  } finally {
    global.wx = previousWx
  }
  assert.ok(strokeStyles.includes("#0052d9"))
  assert.ok(strokeStyles.includes("#DCE4EF"))
  assert.ok(fillStyles.includes("#0052d9"))
  assert.ok(fillStyles.includes("#64748B"))
})

test("batch3 group6: creating a student records the local creation date", () => {
  const page = loadPageDefinition("../pages/student-edit/index.js")
  const previous = {
    updateData: store.updateData,
    makeId: store.makeId,
    localDate: store.localDate,
    wx: global.wx,
    getCurrentPages: global.getCurrentPages,
    setTimeout: global.setTimeout
  }
  const data = store.emptyData()
  store.updateData = function (update) { update(data) }
  store.makeId = function () { return "new-student" }
  store.localDate = function () { return "2026-06-14" }
  global.wx = { navigateBack() {} }
  global.getCurrentPages = function () {
    return [{ selectComponent() { return { show() {} } } }]
  }
  global.setTimeout = function (callback) { callback() }
  try {
    page.save.call({
      data: {
        id: "",
        isEdit: false,
        name: "新学生",
        grade: "一年级",
        phone: "",
        address: "",
        goal: "",
        totalLessons: "10",
        remaining: "",
        price: "100",
        tags: ""
      }
    })
  } finally {
    store.updateData = previous.updateData
    store.makeId = previous.makeId
    store.localDate = previous.localDate
    global.wx = previous.wx
    global.getCurrentPages = previous.getCurrentPages
    global.setTimeout = previous.setTimeout
  }

  assert.equal(data.students[0].createdAt, "2026-06-14")
})

test("batch3.7 group2: saving two selected tags splits the full-width comma", () => {
  const page = loadPageDefinition("../pages/student-edit/index.js")
  const previous = {
    updateData: store.updateData,
    wx: global.wx,
    getCurrentPages: global.getCurrentPages,
    setTimeout: global.setTimeout
  }
  const data = dataWith({
    students: [{
      id: "s1",
      name: "小明",
      grade: "一年级",
      totalLessons: 10,
      remaining: 8,
      price: 100,
      tags: []
    }]
  })
  store.updateData = function (update) { update(data) }
  global.wx = { navigateBack() {} }
  global.getCurrentPages = function () {
    return [{ selectComponent() { return { show() {} } } }]
  }
  global.setTimeout = function (callback) { callback() }
  const context = {
    data: {
      id: "s1",
      isEdit: true,
      name: "小明",
      grade: "一年级",
      phone: "",
      address: "",
      goal: "",
      totalLessons: "10",
      remaining: "8",
      price: "100",
      tags: "",
      selectedTags: []
    },
    setData(changes) { Object.assign(this.data, changes) }
  }
  try {
    page.toggleTag.call(context, { currentTarget: { dataset: { tag: "阅读理解" } } })
    page.toggleTag.call(context, { currentTarget: { dataset: { tag: "作文" } } })
    page.save.call(context)
  } finally {
    store.updateData = previous.updateData
    global.wx = previous.wx
    global.getCurrentPages = previous.getCurrentPages
    global.setTimeout = previous.setTimeout
  }

  assert.deepEqual(data.students[0].tags, ["阅读理解", "作文"])
})

test("batch3.5 group C: enrolled trials convert once and hide the conversion action", () => {
  const data = dataWith({
    trials: [
      { id: "t1", name: "试听学生", status: "已报名", grade: "一年级" },
      { id: "t2", name: "待联系学生", status: "已联系" }
    ]
  })
  const student = store.convertTrial(data, "t1")
  assert.ok(student)
  assert.equal(data.students.length, 1)
  assert.equal(data.trials[0].status, "已报名")
  assert.equal(data.trials[0].convertedStudentId, student.id)
  assert.equal(store.convertTrial(data, "t1"), null)
  assert.equal(store.convertTrial(data, "t2"), null)
  assert.equal(data.students.length, 1)

  const markup = fs.readFileSync(require.resolve("../pages/trials/index.wxml"), "utf8")
  assert.match(markup, /wx:if="\{\{item\.status === '已报名' && !item\.convertedStudentId\}\}"[^>]*bind:tap="convert"/)
})

test("batch3 group7: repeating to a deadline continues beyond eight weeks and stops on the deadline", () => {
  const data = dataWith({ schedule: [] })
  const result = store.generateWeekly(data, {
    studentId: "s1",
    studentName: "小明",
    weekdays: [1],
    weeks: 0,
    until: "2026-04-06",
    start: "18:00",
    end: "19:00",
    startDate: "2026-01-05"
  })

  assert.equal(result.created.length, 14)
  assert.equal(result.skipped.length, 0)
  assert.equal(data.schedule[0].date, "2026-01-05")
  assert.equal(data.schedule[data.schedule.length - 1].date, "2026-04-06")
})

test("batch3 group7: schedule page treats the preset week count as unset when a deadline exists", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const previous = { updateData: store.updateData, generateWeekly: store.generateWeekly, wx: global.wx, getApp: global.getApp }
  let generatedOptions
  store.updateData = function (update) { update(dataWith({ schedule: [] })) }
  store.generateWeekly = function (data, options) {
    generatedOptions = options
    return { created: [], skipped: [] }
  }
  global.wx = { showModal() {} }
  global.getApp = function () { return { makeupTodo: null } }
  try {
    page.addLesson.call({
      data: {
        selectedStudentIds: ["s1"],
        students: [{ id: "s1", name: "小明", price: 200 }],
        formDate: "2026-01-05",
        start: "18:00",
        end: "19:00",
        topic: "课程",
        repeatWeekly: true,
        repeatWeeks: 8,
        repeatUntil: "2026-04-06",
        repeatWeekdays: [1]
      },
      refreshLessons() {},
      refreshCalendar() {},
      setData() {}
    })
  } finally {
    store.updateData = previous.updateData
    store.generateWeekly = previous.generateWeekly
    global.wx = previous.wx
    global.getApp = previous.getApp
  }

  assert.equal(generatedOptions.weeks, 0)
  assert.equal(generatedOptions.until, "2026-04-06")
})

test("batch3.6 group3: deleted trials are hidden and cannot be converted", () => {
  const data = dataWith({
    trials: [
      { id: "active", name: "可见试听", status: "待跟进" },
      { id: "deleted", name: "已删除试听", status: "已报名", deletedAt: 123 }
    ]
  })
  const page = loadPageDefinition("../pages/trials/index.js")
  const previousGetData = store.getData
  const changes = {}
  store.getData = function () { return data }
  try {
    page.refresh.call({ data: { filter: "全部" }, setData(next) { Object.assign(changes, next) } })
  } finally {
    store.getData = previousGetData
  }

  assert.deepEqual(store.listTrials(data).map(item => item.id), ["active"])
  assert.deepEqual(changes.trials.map(item => item.id), ["active"])
  assert.equal(store.convertTrial(data, "deleted"), null)
  assert.equal(data.students.length, 0)
})

test("batch3.6 group3: scheduling a makeup todo synchronizes its leave status", () => {
  const page = loadPageDefinition("../pages/schedule/index.js")
  const data = dataWith({
    students: [{ id: "s1", name: "小明", price: 100 }],
    schedule: [{
      id: "source",
      studentId: "s1",
      studentName: "小明",
      date: "2026-12-10",
      start: "18:00",
      end: "19:00",
      status: "leave"
    }],
    leaves: [{
      id: "lv1",
      studentId: "s1",
      scheduleId: "source",
      makeupDate: "",
      nextTermMakeup: true,
      leaveHandlingMethod: "makeup",
      makeupStatus: "pending",
      processingStatus: "pendingMakeup"
    }]
  })
  const previous = {
    getData: store.getData,
    saveData: store.saveData,
    getApp: global.getApp,
    getCurrentPages: global.getCurrentPages,
    wx: global.wx
  }
  const app = { makeupTodo: { leaveId: "lv1", studentId: "s1", date: "2026-12-16" } }
  store.getData = function () { return data }
  store.saveData = function () { return data }
  global.getApp = function () { return app }
  global.getCurrentPages = function () { return [{ selectComponent() { return { show() {} } } }] }
  global.wx = { showModal() {} }
  try {
    page.addLesson.call({
      data: {
        selectedStudentIds: ["s1"],
        students: data.students,
        formDate: "2026-12-16",
        start: "18:00",
        end: "19:00",
        topic: "",
        repeatWeekly: false
      },
      setData() {},
      refreshLessons() {},
      refreshCalendar() {}
    })
  } finally {
    store.getData = previous.getData
    store.saveData = previous.saveData
    global.getApp = previous.getApp
    global.getCurrentPages = previous.getCurrentPages
    global.wx = previous.wx
  }

  assert.equal(data.leaves[0].makeupDate, "2026-12-16")
  assert.equal(data.leaves[0].nextTermMakeup, false)
  assert.equal(data.leaves[0].leaveHandlingMethod, "makeup")
  assert.equal(data.leaves[0].makeupStatus, "pending")
  assert.equal(data.leaves[0].processingStatus, "pendingMakeup")
})

test("batch3.7 group3: tomorrow lessons exclude deleted, cancelled, and leave schedules", () => {
  const date = "2026-12-13"
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }],
    schedule: [
      { id: "planned", studentId: "s1", date, start: "18:00", status: "planned" },
      { id: "completed", studentId: "s1", date, start: "19:00", status: "completed" },
      { id: "cancelled", studentId: "s1", date, start: "20:00", status: "cancelled" },
      { id: "leave", studentId: "s1", date, start: "21:00", status: "leave" },
      { id: "deleted-flag", studentId: "s1", date, start: "22:00", status: "planned", isDeleted: true },
      { id: "deleted-date", studentId: "s1", date, start: "23:00", status: "planned", deletedAt: 123 }
    ]
  })

  assert.deepEqual(store.tomorrowLessons(data, date).map(item => item.id), ["planned"])
  assert.match(store.buildTomorrowMessage(data, date), /共 1 节课/)
  assert.doesNotMatch(store.buildTomorrowMessage(data, date), /取消|请假|已删/)
})

test("batch3.7 group3: calendar sync recognizes legacy IDs and current fingerprints", () => {
  const calendarSync = require("../utils/calendar-sync.js")
  const item = { id: "p1", date: "2026-12-13", start: "18:00", end: "19:00" }
  const fingerprint = calendarSync.getEventFingerprint(item)

  assert.equal(calendarSync.isEventSynced(["p1"], item), true)
  assert.equal(calendarSync.isEventSynced([fingerprint], item), true)
  assert.equal(calendarSync.isEventSynced(["other"], item), false)
})

test("batch3.6 group3: dashboard active count matches visible students", () => {
  const data = dataWith({
    students: [
      { id: "active", remaining: 5 },
      { id: "archived-flag", remaining: 5, archived: true },
      { id: "archived-status", remaining: 5, status: "archived" },
      { id: "deleted", remaining: 5, isDeleted: true }
    ]
  })

  assert.equal(store.dashboardStats(data, "2026-12").activeCount, store.visibleStudents(data).length)
  assert.equal(store.dashboardStats(data, "2026-12").activeCount, 1)
})

test("batch3.6 group3: homework rate ignores deleted lesson records", () => {
  const data = dataWith({
    lessons: [
      { id: "done", studentId: "s1", homeworkDone: "done" },
      { id: "deleted", studentId: "s1", homeworkDone: "todo", deletedAt: 123 }
    ]
  })

  assert.deepEqual(store.homeworkRate("s1", data), { done: 1, total: 1, rate: 100 })
})

test("batch3.6 group3: confirmation ignores deleted leave records", () => {
  const data = dataWith({
    students: [
      { id: "s1", name: "小明", remaining: 2 },
      { id: "s2", name: "小红", remaining: 2 }
    ],
    schedule: [{
      id: "p1",
      studentId: "s1",
      studentIds: ["s1", "s2"],
      studentNames: ["小明", "小红"],
      date: "2026-12-10",
      start: "18:00",
      end: "19:00",
      status: "planned"
    }],
    leaves: [{ id: "lv1", scheduleId: "p1", studentId: "s1", isDeleted: true }]
  })

  const result = store.confirmLesson(data, "p1")
  assert.equal(result.ok, true)
  assert.deepEqual(result.students, ["小明", "小红"])
})

test("batch3.6 group3: deleted leave records do not make a group fully on leave", () => {
  const data = dataWith({
    students: [
      { id: "s1", name: "小明", price: 100 },
      { id: "s2", name: "小红", price: 100 }
    ],
    schedule: [{
      id: "p1",
      studentId: "s1",
      studentIds: ["s1", "s2"],
      studentNames: ["小明", "小红"],
      date: "2026-12-10",
      start: "18:00",
      end: "19:00",
      status: "planned"
    }],
    leaves: [{ id: "lv1", scheduleId: "p1", studentId: "s1", isDeleted: true }]
  })

  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", {
    studentId: "s2",
    makeupDate: "2026-12-16"
  }).ok, true)
  assert.equal(data.schedule[0].status, "planned")
})

const test = require("node:test")
const assert = require("node:assert/strict")
const store = require("../utils/store.js")
const cloud = require("../utils/cloud.js")
const studentCards = require("../utils/student-cards.js")
const templatePresets = require("../utils/template-presets.js")

function dataWith(overrides) {
  return Object.assign(store.emptyData(), overrides)
}

test("report card wraps long student names within the canvas text area", () => {
  let fontSize = 12
  const ctx = {
    setFontSize: size => { fontSize = size },
    measureText: text => ({ width: text.length * fontSize })
  }
  const layout = studentCards.layoutReportCard(ctx, {
    studentName: "学生姓名超长测试学生姓名超长测试学生姓名超长测试",
    startDate: "2026-09-01",
    endDate: "2027-01-31",
    stats: { progressHighlights: [] }
  })

  assert.ok(layout.nameLines.length > 1)
  assert.ok(layout.nameLines.every(line => ctx.measureText(line).width <= 520))
})

test("v2 migration preserves existing records and only fills missing v3 fields", () => {
  const saved = new Map([
    ["kewu-guanjia-data-version", 2],
    ["kewu-guanjia-v1", {
      students: [{ id: "s1", name: "小明", note: "keep", isDeleted: true, deletedAt: 123 }],
      lessons: [{ id: "l1", studentId: "s1", confirmed: true }],
      schedule: [{ id: "p1", studentId: "s1", date: "2026-12-10" }],
      income: [{ id: "i1", studentId: "s1", amount: 100, paymentStatus: "unpaid" }],
      leaves: [{ id: "lv1", studentId: "s1", makeupStatus: "scheduled", makeupScheduleId: "p2" }],
      customField: "preserved"
    }]
  ])
  global.wx = {
    getStorageSync: key => saved.get(key),
    setStorageSync: (key, value) => saved.set(key, value)
  }

  assert.equal(store.getData().students[0].note, "keep")
  assert.equal(saved.get("kewu-guanjia-data-version"), 3)
  const migrated = saved.get("kewu-guanjia-v1")
  assert.equal(migrated.students[0].isDeleted, true)
  assert.equal(migrated.students[0].deletedAt, 123)
  assert.equal(migrated.students[0].name, "小明")
  assert.equal(migrated.lessons[0].isDeleted, false)
  assert.equal(migrated.income[0].paymentStatus, "unpaid")
  assert.equal(migrated.income[0].paidAt, null)
  assert.equal(migrated.schedule[0].deletedAt, null)
  assert.equal(migrated.leaves[0].makeupStatus, "scheduled")
  assert.equal(migrated.leaves[0].makeupScheduleId, "p2")
  assert.equal(migrated.leaves[0].leaveHandlingMethod, "makeup")
  assert.equal(migrated.leaves[0].makeupDate, null)
  assert.equal(migrated.leaves[0].nextTermMakeup, false)
  assert.equal(migrated.leaves[0].refundAmount, 0)
  assert.equal(migrated.leaves[0].refundIncomeId, null)
  assert.equal(migrated.leaves[0].processingStatus, "pendingMakeup")
  assert.equal(migrated.customField, "preserved")
  const snapshot = JSON.stringify(migrated)
  assert.equal(store.migrateIfNeeded(), false)
  assert.equal(JSON.stringify(saved.get("kewu-guanjia-v1")), snapshot)
})

test("unpaid income filtering and urge message use student, amount, and lesson details", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }],
    lessons: [{ id: "l1", date: "2026-12-08", start: "15:00" }],
    income: [
      { id: "i1", studentId: "s1", lessonId: "l1", lessonCount: 2, amount: 300, paymentStatus: "unpaid" },
      { id: "i2", amount: 10, paymentStatus: "paid" },
      { id: "i3", amount: 10, paymentStatus: "unpaid", isDeleted: true }
    ]
  })
  assert.deepEqual(store.listUnpaidIncome(data).map(item => item.id), ["i1"])
  const message = store.buildUrgeMessage(data.income[0], data)
  assert.match(message, /小明/)
  assert.match(message, /¥300/)
  assert.match(message, /2课时/)
  assert.match(message, /2026-12-08 15:00/)
  assert.match(store.buildUrgeMessage({ amount: 12 }, {}), /¥12/)
})

test("soft delete hides records, exposes recycle bin, and restores linked records", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }],
    schedule: [{ id: "p1", studentId: "s1" }],
    lessons: [{ id: "l1", studentId: "s1" }],
    income: [{ id: "i1", studentId: "s1" }, { id: "i2", lessonId: "l1" }]
  })
  assert.equal(store.softDelete(data, "students", "s1", 100), true)
  assert.equal(store.visibleStudents(data).length, 0)
  assert.equal(store.listRecycleBin(data).length, 5)
  assert.equal(data.income[0].deletedWithStudentId, "s1")
  assert.equal(data.income[1].deletedWithStudentId, "s1")
  assert.equal(store.restoreRecord(data, "students", "s1"), true)
  assert.equal(store.visibleStudents(data).length, 1)
  assert.equal(data.schedule[0].isDeleted, false)
  assert.equal(data.income[0].deletedAt, null)
  assert.equal(data.income[1].isDeleted, false)
  assert.equal(store.listRecycleBin(data).length, 0)
})

test("archiving hides students separately from soft deletion and supports restoration", () => {
  const data = dataWith({
    students: [
      { id: "active", name: "在读" },
      { id: "archived", name: "归档", status: "archived" }
    ]
  })
  assert.deepEqual(store.visibleStudents(data).map(item => item.id), ["active"])
  assert.deepEqual(store.listArchivedStudents(data).map(item => item.id), ["archived"])
  data.students[1].status = "active"
  assert.deepEqual(store.visibleStudents(data).map(item => item.id), ["active", "archived"])
})

test("leave makeup todos remain while scheduled and disappear after completion", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明" }],
    leaves: [{ id: "lv1", studentId: "s1", date: "2026-12-01", makeupStatus: "pending" }]
  })
  assert.equal(store.listMakeupTodos(data)[0].studentName, "小明")
  data.leaves[0].makeupStatus = "scheduled"
  data.leaves[0].makeupScheduleId = "p1"
  assert.equal(store.listMakeupTodos(data).length, 1)
  assert.equal(store.markMakeupCompleted(data, "lv1"), true)
  assert.equal(store.listMakeupTodos(data).length, 0)
})

test("v3 leave handling supports makeup, refund, cancel, grouping and conflicts", () => {
  const data = dataWith({
    students: [{ id: "s1", name: "小明", status: "active" }],
    schedule: [
      { id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-11", start: "15:00", end: "16:00", status: "planned" },
      { id: "p2", studentId: "s1", studentName: "小明", date: "2026-12-12", start: "15:00", end: "16:00", status: "planned" }
    ]
  })

  const custom = store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-20", reason: "事假" })
  assert.equal(custom.ok, true)
  assert.equal(data.leaves[0].makeupDate, "2026-12-20")
  assert.equal(store.listMakeupTodos(data).near.length, 1)

  const nextData = dataWith({ students: [{ id: "s1", name: "小明" }], schedule: [{ id: "p2", studentId: "s1", date: "2026-12-12", start: "15:00", end: "16:00" }] })
  const next = store.applyLeaveHandling(nextData, "p2", "makeup", { nextTermMakeup: true })
  assert.equal(next.ok, true)
  assert.equal(nextData.leaves[0].makeupDate, null)
  assert.equal(store.listMakeupTodos(nextData).nextTerm.length, 1)

  const refundData = dataWith({ students: [{ id: "s1", name: "小明" }], schedule: [{ id: "p3", studentId: "s1", studentName: "小明", date: "2026-12-13", start: "15:00", end: "16:00" }] })
  const refund = store.applyLeaveHandling(refundData, "p3", "refund", { refundAmount: 120 })
  assert.equal(refund.ok, true)
  assert.equal(refundData.income[0].type, "refund")
  assert.equal(refundData.income[0].amount, -120)
  assert.equal(refundData.leaves[0].refundIncomeId, refundData.income[0].id)
  assert.equal(store.listMakeupTodos(refundData).length, 0)
  assert.equal(store.netIncome(refundData), -120)

  const cancelData = dataWith({ schedule: [{ id: "p4", studentId: "s1", date: "2026-12-14", start: "15:00", end: "16:00" }] })
  assert.equal(store.applyLeaveHandling(cancelData, "p4", "cancel", {}).ok, true)
  assert.equal(store.listMakeupTodos(cancelData).length, 0)
})

test("makeup conflict and net income use existing records without refund duplicates", () => {
  const data = dataWith({
    schedule: [
      { id: "p1", date: "2026-12-15", start: "15:00", end: "16:00" },
      { id: "p2", date: "2026-12-15", start: "16:00", end: "17:00" }
    ],
    income: [
      { id: "i1", date: "2026-12-01", amount: 300, type: "lesson" },
      { id: "i2", date: "2026-12-02", amount: -80, type: "refund", refundType: true }
    ]
  })
  assert.equal(store.checkMakeupConflict(data, "2026-12-15", "15:30", "16:30"), true)
  assert.equal(store.checkMakeupConflict(data, "2026-12-16", "15:30", "16:30"), false)
  assert.equal(store.checkMakeupConflict(data, { date: "2026-12-15", start: "15:30", end: "16:30" }, "p1"), true)
  assert.equal(store.netIncome(data), 220)
})

test("refund income is netted in monthly settlement and dashboard statistics", () => {
  const data = dataWith({
    income: [
      { id: "i1", lessonId: "l1", date: "2026-12-03", amount: 300, type: "lesson" },
      { id: "i2", lessonId: "l1", date: "2026-12-20", amount: -80, type: "refund", refundType: true },
      { id: "i3", date: "2026-12-21", amount: 500, type: "refund", refundType: true, isDeleted: true }
    ],
    lessons: [{ id: "l1", studentId: "s1", date: "2026-12-03", confirmed: true }],
  })

  assert.equal(store.netIncome(data.income), 220)
  const statement = store.monthlyStatement(data, "2026-12")
  assert.equal(statement.total, 220)

  const dashboard = store.dashboardStats(data, "2026-12")
  assert.equal(dashboard.totalIncome, 220)
  assert.equal(dashboard.series.find(item => item.month === "2026-12").income, 220)
  assert.deepEqual(dashboard.refunds.map(item => item.id), ["i2"])
})

test("v3 migration fills leave fields and preserves old data and dates", () => {
  const data = dataWith({
    schedule: [{ id: "p1", date: "2026-12-18", start: "15:00", end: "16:00" }],
    leaves: [{
      id: "lv1", studentId: "s1", date: "2026-12-11", reason: "保留",
      makeupStatus: "scheduled", makeupScheduleId: "p1", customField: "keep"
    }]
  })
  const snapshot = JSON.stringify(data)
  store.migrateData(data)
  assert.equal(data.leaves[0].reason, "保留")
  assert.equal(data.leaves[0].customField, "keep")
  assert.equal(data.leaves[0].leaveHandlingMethod, "makeup")
  assert.equal(data.leaves[0].makeupDate, "2026-12-18")
  assert.equal(data.leaves[0].nextTermMakeup, false)
  assert.equal(data.leaves[0].refundAmount, 0)
  assert.equal(data.leaves[0].refundIncomeId, null)
  assert.equal(data.leaves[0].processingStatus, "pendingMakeup")
  assert.notEqual(JSON.stringify(data), snapshot)
})

test("template placeholders fill known context and retain missing placeholders", () => {
  assert.equal(
    store.renderTemplate("{{学生名}} {{日期}} {{时间}} {{金额}}", { studentName: "小明", date: "周一", time: "15:00", amount: "300元" }),
    "小明 周一 15:00 300元"
  )
  assert.equal(store.renderTemplate("{学生名} {{日期}} {时间} {{金额}}", { studentName: "小明", date: "周一", time: "15:00", amount: "300元" }), "小明 周一 15:00 300元")
  assert.equal(store.renderTemplate("请确认{{学生名}}在{{日期}}上课", {}), "请确认{{学生名}}在{{日期}}上课")
})

test("template library starts empty and persists manually created templates", () => {
  const previousWx = global.wx
  const saved = new Map()
  global.wx = {
    getStorageSync: key => saved.get(key),
    setStorageSync: (key, value) => saved.set(key, value)
  }
  try {
    const defaults = store.getTemplates()
    assert.deepEqual(defaults, [])
    const added = store.addTemplate({ category: "确认上课", name: "临时模板", content: "您好" })
    const created = added.find(item => item.name === "临时模板")
    assert.ok(created.id)
    assert.ok(created.createdAt)
    store.updateTemplate(created.id, { category: "请假回复", name: "请假模板" })
    assert.equal(store.getTemplates().find(item => item.id === created.id).category, "请假回复")
    store.deleteTemplate(created.id)
    assert.equal(store.getTemplates().some(item => item.id === created.id), false)
    assert.equal(saved.get(store.TEMPLATES_KEY).length, 0)
  } finally {
    if (previousWx === undefined) delete global.wx
    else global.wx = previousWx
  }
})

test("month calendar marks dates with scheduled classes", () => {
  const data = dataWith({
    schedule: [
      { id: "p1", studentId: "s1", date: "2026-12-03", start: "16:00" },
      { id: "p2", studentId: "s2", date: "2026-12-03", start: "14:00" },
      { id: "p3", studentId: "s1", date: "2026-12-04", isDeleted: true }
    ]
  })
  const calendar = store.monthCalendar(data, "2026-12")
  assert.equal(calendar.days.length, 31)
  assert.equal(calendar.days[2].hasLesson, true)
  assert.equal(calendar.days[2].lessons.length, 2)
  assert.equal(calendar.days[3].hasLesson, false)
})

test("schedule month and list views preserve dates, records, and lesson statuses", () => {
  const data = dataWith({
    schedule: [
      { id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-03", start: "16:00", end: "17:00", status: "planned", makeupForLeaveId: "lv1" },
      { id: "p2", studentId: "s1", studentName: "小明", date: "2026-12-03", start: "17:00", end: "18:00", status: "leave" },
      { id: "p3", studentId: "s1", studentName: "小明", date: "2026-12-04", start: "16:00", end: "17:00", status: "cancelled" }
    ]
  })
  const snapshot = JSON.stringify(data)
  let page
  const previousPage = global.Page
  const previousGetApp = global.getApp
  const originalGetData = store.getData
  global.Page = definition => { page = definition }
  global.getApp = () => ({})
  store.getData = () => data
  delete require.cache[require.resolve("../pages/schedule/index.js")]
  require("../pages/schedule/index.js")

  const context = Object.assign({}, page, {
    data: Object.assign({}, page.data),
    setData(updates) { Object.assign(this.data, updates) }
  })
  context.data.selectedDate = "2026-12-03"
  try {
    page.onShow.call(context)
    page.toggleView.call(context, { currentTarget: { dataset: { view: "month" } } })
    assert.equal(context.data.viewMode, "month")
    assert.equal(context.data.calendarDays.find(day => day.date === "2026-12-03").hasLesson, true)
    page.selectDate.call(context, { currentTarget: { dataset: { date: "2026-12-05" } } })
    assert.equal(context.data.lessons.length, 0)
    page.shiftMonth.call(context, { currentTarget: { dataset: { offset: 1 } } })
    assert.equal(context.data.viewMonth, "2027-01")
    assert.equal(context.data.selectedDate, "2027-01-05")
    page.shiftMonth.call(context, { currentTarget: { dataset: { offset: -1 } } })
    page.selectDate.call(context, { currentTarget: { dataset: { date: "2026-12-03" } } })
    page.toggleView.call(context, { currentTarget: { dataset: { view: "list" } } })
    const listedLessons = context.data.lessons.map(item => [item.id, item.status, item.makeupForLeaveId])
    assert.deepEqual(listedLessons, [
      ["p1", "planned", "lv1"],
      ["p2", "leave", undefined]
    ])
    assert.deepEqual(context.data.calendarDays.find(day => day.date === "2026-12-03").lessons.map(item => [item.id, item.status, item.makeupForLeaveId]), listedLessons)
    page.selectDate.call(context, { currentTarget: { dataset: { date: "2026-12-04" } } })
    assert.equal(context.data.lessons[0].status, "cancelled")
    assert.equal(JSON.stringify(data), snapshot)
  } finally {
    store.getData = originalGetData
    if (previousPage === undefined) delete global.Page
    else global.Page = previousPage
    if (previousGetApp === undefined) delete global.getApp
    else global.getApp = previousGetApp
  }
})

test("report card stats calculate period attendance, homework, and use actual scores", () => {
  const data = dataWith({
    lessons: [
      { id: "l1", studentId: "s1", date: "2026-09-10", confirmed: true, homeworkDone: "done" },
      { id: "l2", studentId: "s1", date: "2026-09-17", confirmed: true, homeworkDone: "todo" },
      { id: "l3", studentId: "s1", date: "2026-10-01", confirmed: true, homeworkDone: "done" }
    ],
    leaves: [{ id: "lv1", studentId: "s1", date: "2026-09-24" }],
    scores: [{ id: "sc1", studentId: "s1", date: "2026-09-20", score: 88 }]
  })
  const stats = store.reportCardStats(data, "s1", "2026-09-01", "2026-09-30")
  assert.equal(stats.totalLessons, 2)
  assert.equal(stats.attendanceRate, 67)
  assert.equal(stats.homeworkCompletionRate, 50)
  assert.equal(stats.progressHighlights[0].score, 88)
  assert.equal(store.reportCardStats(data, "missing", "2026-09-01", "2026-09-30").progressHighlights, "暂无记录")
})

test("cloud and subscription settings are normalized and only prompt when appropriate", () => {
  const settings = store.normalizeSettings({
    cloudEnvId: "  env-123  ",
    tomorrowTemplateId: " tpl-course ",
    renewalTemplateId: "",
    subscribePrompted: true,
    subscribeRejected: false
  })
  assert.equal(settings.cloudEnvId, "env-123")
  assert.equal(settings.tomorrowTemplateId, "tpl-course")
  assert.equal(settings.subscribePrompted, true)
  assert.equal(store.shouldRequestSubscribe(settings), false)

  const ready = store.normalizeSettings({
    cloudEnvId: "",
    tomorrowTemplateId: "tpl-course",
    renewalTemplateId: "tpl-renew"
  })
  assert.equal(store.shouldRequestSubscribe(ready), true)
  assert.equal(store.shouldRequestSubscribe(store.normalizeSettings({
    tomorrowTemplateId: "tpl-course",
    subscribeRejected: true
  })), false)
})

test("shared cloud merge preserves local fields and supplements missing cloud data", () => {
  const local = [
    { id: "s1", name: "本地名", remaining: 2, custom: "保留" },
    { id: "s2", name: "仅本地", remaining: 5 }
  ]
  const cloudRecords = [
    { id: "s1", name: "云端名", remaining: 1 },
    { id: "s3", name: "仅云端", remaining: 3 }
  ]
  const merged = cloud.mergeRecords(local, cloudRecords)
  assert.equal(merged.length, 3)
  assert.equal(merged.find(item => item.id === "s1").name, "本地名")
  assert.equal(merged.find(item => item.id === "s1").remaining, 2)
  assert.equal(merged.find(item => item.id === "s1").custom, "保留")
  assert.equal(merged.find(item => item.id === "s2").name, "仅本地")
  assert.equal(merged.find(item => item.id === "s3").name, "仅云端")
})

test("weekly repeat generates lessons on every selected weekday and stamps the batch id", () => {
  const data = dataWith({ schedule: [] })
  const result = store.generateWeekly(data, { studentId: "s1", studentName: "小明", price: 200, weekdays: [1, 3], batchId: "b1", start: "18:00", end: "19:00", weeks: 2, until: "",   topic: "课程主题", startDate: "2026-12-07" })
  assert.equal(result.created.length, 4)
  assert.equal(result.skipped.length, 0)
  assert.equal(data.schedule.length, 4)
  assert.equal(data.schedule.every(item => item.batchId === "b1"), true)
  assert.deepEqual(data.schedule.map(item => item.date).sort(), ["2026-12-07", "2026-12-09", "2026-12-14", "2026-12-16"])
})

test("weekly repeat skips conflicting dates per weekday and reports them", () => {
  const data = dataWith({ schedule: [{ id: "p0", studentId: "s2", date: "2026-12-09", start: "18:00", end: "19:00", status: "planned" }] })
  const result = store.generateWeekly(data, { studentId: "s1", studentName: "小明", price: 200, weekdays: [1, 3], batchId: "b2", start: "18:00", end: "19:00", weeks: 2, until: "", topic: "课程", startDate: "2026-12-07" })
  assert.equal(result.created.length, 3)
  assert.equal(result.skipped.length, 1)
  assert.equal(result.skipped[0].date, "2026-12-09")
})

test("deleteBatch soft-deletes one batch and leaves other lessons alone", () => {
  const data = dataWith({ schedule: [{ id: "p1", batchId: "b1", date: "2026-12-07", status: "planned" }, { id: "p2", batchId: "b1", date: "2026-12-09", status: "planned" }, { id: "p3", batchId: "b2", date: "2026-12-07", status: "planned" }, { id: "p4", date: "2026-12-07", status: "planned" }] })
  assert.equal(store.deleteBatch(data, "b1"), 2)
  assert.equal(data.schedule.find(item => item.id === "p1").isDeleted, true)
  assert.equal(data.schedule.find(item => item.id === "p2").isDeleted, true)
  assert.equal(data.schedule.find(item => item.id === "p3").isDeleted, undefined)
  assert.equal(data.schedule.find(item => item.id === "p4").isDeleted, undefined)
  assert.equal(store.deleteBatch(data, "b1"), 0)
})

test("makeup with a chosen date creates a formal lesson linked to the original", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明", price: 200 }], schedule: [{ id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-09", start: "18:00", end: "19:00", topic: "课程", price: 200, status: "planned" }] })
  const result = store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-12", reason: "事假" })
  assert.equal(result.ok, true)
  assert.equal(data.schedule.length, 2)
  const makeup = data.schedule.find(function (item) { return item.makeupForLeaveId })
  assert.ok(makeup)
  assert.equal(makeup.date, "2026-12-12")
  assert.equal(makeup.start, "18:00")
  assert.equal(makeup.end, "19:00")
  assert.equal(makeup.status, "planned")
  assert.equal(makeup.makeup, true)
  assert.equal(makeup.price, 200)
  assert.equal(makeup.makeupSourceScheduleId, "p1")
  assert.equal(makeup.makeupSourceDate, "2026-12-09")
  assert.equal(makeup.makeupLabel, "补 12月9日请假的课")
  assert.deepEqual(makeup.studentIds, ["s1"])
  assert.deepEqual(makeup.studentNames, ["小明"])
  assert.equal(data.leaves[0].makeupScheduleId, makeup.id)
  assert.equal(data.schedule[0].status, "leave")
  assert.equal(store.listMakeupTodos(data).near.length, 1)
})

test("repeating makeup handling returns success without a second lesson", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明" }], schedule: [{ id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-09", start: "18:00", end: "19:00", status: "planned" }] })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-12" }).ok, true)
  const firstId = data.leaves[0].makeupScheduleId
  assert.ok(firstId)
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-12" }).ok, true)
  assert.equal(data.schedule.length, 2)
  assert.equal(data.leaves[0].makeupScheduleId, firstId)
  assert.equal(data.leaves[0].makeupDate, "2026-12-12")
})

test("makeup on a conflicting date is rejected and creates no lesson", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明" }], schedule: [
    { id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-09", start: "18:00", end: "19:00", status: "planned" },
    { id: "p2", studentId: "s1", studentName: "小明", date: "2026-12-12", start: "18:00", end: "19:00", status: "planned" }
  ] })
  const result = store.applyLeaveHandling(data, "p1", "makeup", { makeupDate: "2026-12-12" })
  assert.equal(result.ok, false)
  assert.ok(String(result.message).indexOf("补课时间冲突") > -1)
  assert.equal(data.schedule.length, 2)
  assert.equal(data.leaves.length, 0)
  assert.equal(store.listMakeupTodos(data).near.length, 0)
})

test("next-term makeup creates no lesson and stays in the next-term todos", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明" }], schedule: [{ id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-09", start: "18:00", end: "19:00", status: "planned" }] })
  const result = store.applyLeaveHandling(data, "p1", "makeup", { nextTermMakeup: true })
  assert.equal(result.ok, true)
  assert.equal(data.schedule.length, 1)
  assert.equal(data.leaves[0].nextTermMakeup, true)
  assert.equal(data.leaves[0].makeupScheduleId, null)
  assert.equal(store.listMakeupTodos(data).nextTerm.length, 1)
  assert.equal(store.listMakeupTodos(data).near.length, 0)
})

test("weekly repeat generates group lessons with the full student roster and prices", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明" }, { id: "s2", name: "小红" }] })
  const result = store.generateWeekly(data, { studentId: "s1", studentName: "小明", studentIds: ["s1", "s2"], studentNames: ["小明", "小红"], studentPrices: { s1: 200, s2: 150 }, price: 200, weekdays: [1], weeks: 1, start: "18:00", end: "19:00", startDate: "2026-12-07", batchId: "b9" })
  assert.equal(result.created.length, 1)
  const lesson = result.created[0]
  assert.deepEqual(lesson.studentIds, ["s1", "s2"])
  assert.deepEqual(lesson.studentNames, ["小明", "小红"])
  assert.deepEqual(lesson.studentPrices, { s1: 200, s2: 150 })
  assert.equal(lesson.batchId, "b9")
  assert.equal(lesson.date, "2026-12-07")
  assert.equal(store.lessonGroupLabel(lesson), "小组课·2人")
  assert.equal(store.lessonTotalPrice(lesson), 350)
})

test("confirmLesson deducts one hour and records income per attending student", () => {
  const data = dataWith({ students: [
    { id: "s1", name: "小明", price: 200, remaining: 5, consumed: 0 },
    { id: "s2", name: "小红", price: 150, remaining: 3, consumed: 2 }
  ], schedule: [
    { id: "p1", studentId: "s1", studentName: "小明", studentIds: ["s1", "s2"], studentNames: ["小明", "小红"], studentPrices: { s1: 200, s2: 150 }, price: 200, date: "2026-12-09", start: "18:00", end: "19:00", topic: "课程", status: "planned" }
  ] })
  const result = store.confirmLesson(data, "p1")
  assert.equal(result.ok, true)
  assert.equal(data.students[0].remaining, 4)
  assert.equal(data.students[0].consumed, 1)
  assert.equal(data.students[1].remaining, 2)
  assert.equal(data.students[1].consumed, 3)
  assert.equal(data.lessons.length, 2)
  assert.equal(data.lessons.filter(function (item) { return item.studentId === "s1" }).length, 1)
  assert.equal(data.lessons.filter(function (item) { return item.studentId === "s2" }).length, 1)
  assert.equal(data.income.length, 2)
  assert.equal(data.income.find(function (item) { return item.studentId === "s1" }).amount, 200)
  assert.equal(data.income.find(function (item) { return item.studentId === "s2" }).amount, 150)
  assert.equal(data.schedule[0].status, "completed")
})

test("one student leaving a group lesson keeps the lesson planned for the others", () => {
  const data = dataWith({ students: [
    { id: "s1", name: "小明", price: 200, remaining: 5, consumed: 0 },
    { id: "s2", name: "小红", price: 150, remaining: 3, consumed: 2 }
  ], schedule: [
    { id: "p1", studentId: "s1", studentName: "小明", studentIds: ["s1", "s2"], studentNames: ["小明", "小红"], studentPrices: { s1: 200, s2: 150 }, price: 200, date: "2026-12-09", start: "18:00", end: "19:00", topic: "课程", status: "planned" }
  ] })
  const leave = store.applyLeaveHandling(data, "p1", "makeup", { studentId: "s1", makeupDate: "2026-12-12", reason: "事假" })
  assert.equal(leave.ok, true)
  assert.equal(data.leaves.length, 1)
  assert.equal(data.leaves[0].studentId, "s1")
  assert.equal(data.schedule[0].status, "planned")
  const makeup = data.schedule.find(function (item) { return item.makeupForLeaveId })
  assert.ok(makeup)
  assert.deepEqual(makeup.studentIds, ["s1"])
  assert.equal(makeup.date, "2026-12-12")
  assert.equal(store.listMakeupTodos(data).near.length, 1)
  const confirmed = store.confirmLesson(data, "p1")
  assert.equal(confirmed.ok, true)
  assert.equal(data.students[0].remaining, 5)
  assert.equal(data.students[1].remaining, 2)
  assert.equal(data.lessons.length, 1)
  assert.equal(data.lessons[0].studentId, "s2")
  assert.equal(data.income.length, 1)
  assert.equal(data.income[0].studentId, "s2")
  assert.equal(data.income[0].amount, 150)
})

test("a group lesson becomes leave only when every student has left", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明" }, { id: "s2", name: "小红" }], schedule: [
    { id: "p1", studentId: "s1", studentName: "小明", studentIds: ["s1", "s2"], studentNames: ["小明", "小红"], price: 200, date: "2026-12-09", start: "18:00", end: "19:00", status: "planned" }
  ] })
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { studentId: "s1", makeupDate: "2026-12-12" }).ok, true)
  assert.equal(data.schedule[0].status, "planned")
  assert.equal(store.applyLeaveHandling(data, "p1", "makeup", { studentId: "s2", makeupDate: "2026-12-13" }).ok, true)
  assert.equal(data.schedule[0].status, "leave")
  assert.equal(data.leaves.length, 2)
})

test("confirmLesson on a single lesson keeps the old one-student flow", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明", price: 200, remaining: 2, consumed: 1 }], schedule: [
    { id: "p1", studentId: "s1", studentName: "小明", date: "2026-12-09", start: "18:00", end: "19:00", topic: "课程", price: 200, status: "planned" }
  ] })
  const result = store.confirmLesson(data, "p1")
  assert.equal(result.ok, true)
  assert.equal(data.students[0].remaining, 1)
  assert.equal(data.students[0].consumed, 2)
  assert.equal(data.lessons.length, 1)
  assert.equal(data.lessons[0].amount, 200)
  assert.equal(data.income.length, 1)
  assert.equal(data.income[0].amount, 200)
  assert.equal(data.schedule[0].status, "completed")
  assert.deepEqual(store.lessonStudentIds(data.schedule[0]), ["s1"])
  assert.equal(store.lessonGroupLabel(data.schedule[0]), "一对一")
  assert.equal(store.lessonTotalPrice(data.schedule[0]), 200)
})

test("confirmLesson refuses when a participating student has no hours left", () => {
  const data = dataWith({ students: [
    { id: "s1", name: "小明", price: 200, remaining: 0, consumed: 5 },
    { id: "s2", name: "小红", price: 150, remaining: 3, consumed: 0 }
  ], schedule: [
    { id: "p1", studentId: "s1", studentName: "小明", studentIds: ["s1", "s2"], studentNames: ["小明", "小红"], studentPrices: { s1: 200, s2: 150 }, price: 200, date: "2026-12-09", start: "18:00", end: "19:00", status: "planned" }
  ] })
  const result = store.confirmLesson(data, "p1")
  assert.equal(result.ok, false)
  assert.ok(String(result.message).indexOf("小明") > -1)
  assert.equal(data.students[0].remaining, 0)
  assert.equal(data.students[1].remaining, 3)
  assert.equal(data.lessons.length, 0)
  assert.equal(data.income.length, 0)
  assert.equal(data.schedule[0].status, "planned")
})

// 北京时间 (Asia/Shanghai) 口径: 辅助函数不依赖设备本地时区, 用 TZ=... npm test 验证。
test("北京时间 localDate/addDays: 今天与跨月跨年日期一致", () => {
  const today = store.localDate();
  assert.equal(today.length, 10);
  assert.equal(store.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(store.addDays("2026-12-01", -1), "2026-11-30");
  assert.equal(store.addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(store.addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(store.addDays(today, 0), today);
});

test("北京时间 weekdayOf/shiftMonthKey: 星期与月份平移", () => {
  assert.equal(store.weekdayOf("2026-12-07"), 1);
  assert.equal(store.weekdayOf("2026-12-06"), 0);
  assert.equal(store.shiftMonthKey("2026-12", -1), "2026-11");
  assert.equal(store.shiftMonthKey("2026-12", 1), "2027-01");
  assert.equal(store.shiftMonthKey("2026-01", -1), "2025-12");
  assert.equal(store.shiftMonthKey("2026-12", -5), "2026-07");
});

test("北京时间 formatBeijingTime: 固定时间戳按 UTC+8 显示", () => {
  assert.equal(store.formatBeijingTime(Date.UTC(2026, 11, 10, 23, 0, 0)), "2026-12-11 07:00");
  assert.equal(store.formatBeijingTime(Date.UTC(2026, 11, 10, 15, 59, 0)), "2026-12-10 23:59");
});

test("北京时间 generateWeekly: 重复生成日期不受设备时区影响", () => {
  const data = dataWith({ students: [{ id: "s1", name: "小明", price: 200, remaining: 10, totalLessons: 10 }] });
  const result = store.generateWeekly(data, { studentId: "s1", studentName: "小明", price: 200, startDate: "2026-12-07", until: "2026-12-20", weekdays: [1, 3], weeks: 2, start: "18:00", end: "19:00" });
  assert.equal(result.created.length, 4);
  assert.deepEqual(data.schedule.map((item) => item.date).sort(), ["2026-12-07", "2026-12-09", "2026-12-14", "2026-12-16"]);
});

// 课后反馈「选句子」: 句子库并入话术模板库「课后反馈」分类, 记录页从该分类读。
const feedback = require("../utils/feedback");

test("示例话术只通过可选示例包提供", () => {
  const templates = templatePresets.GENERAL_TEMPLATES
  assert.equal(templates.length, 12)
  templates.forEach((item) => {
    assert.ok(store.TEMPLATE_CATEGORIES.indexOf(item.category) >= 0, item.category);
  });
  assert.ok(templatePresets.getSubjectTemplates("数学").length > 0)
  assert.ok(templatePresets.getSubjectTemplates("自定义学科").length === 0)
});

test("反馈句子占位符：{{学生名}}按学生名替换", () => {
  assert.equal(store.renderTemplate({ content: "{{学生名}}今天表现很好。" }, { studentName: "小明" }), "小明今天表现很好。");
});

test("选句子填入：替换对应行，缺行时补在老师行之前", () => {
  const base = ["课后反馈", "学生：小明", "课程内容：课程主题", "课堂表现：表现良好", "作业：无", "作业完成：已完成", "老师：任课老师"].join("\n");
  const replaced = feedback.applyFeedbackSentence(base, "表现好", "今天上课特别专注。");
  assert.ok(replaced.includes("课堂表现：今天上课特别专注。"));
  assert.ok(replaced.includes("课程内容：课程主题"));
  const noLine = ["课后反馈", "学生：小明", "课程内容：课程主题", "作业：无", "老师：任课老师"].join("\n");
  const inserted = feedback.applyFeedbackSentence(noLine, "表现好", "今天上课特别专注。");
  assert.ok(inserted.indexOf("课堂表现：今天上课特别专注。") < inserted.indexOf("老师：任课老师"));
  const homework = feedback.applyFeedbackSentence(base, "作业", "把课文读三遍。");
  assert.ok(homework.includes("作业：把课文读三遍。"));
  const praise = feedback.applyFeedbackSentence(base, "鼓励表扬", "今天举手很积极，继续保持！");
  assert.ok(praise.indexOf("今天举手很积极，继续保持！") < praise.indexOf("老师：任课老师"));
  assert.equal(feedback.applyFeedbackSentence("", "表现好", "今天上课特别专注。"), "课堂表现：今天上课特别专注。");
});

test("年级选项为固定的九个且顺序正确", () => {
  assert.deepEqual(store.GRADE_OPTIONS, ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级", "初一", "初二", "初三"]);
  assert.equal(store.GRADE_OPTIONS.indexOf("初一"), 6);
  assert.equal(store.GRADE_OPTIONS.indexOf("六年级"), 5);
  assert.equal(store.GRADE_OPTIONS.indexOf("五年级下"), -1);
});

test("试听列表只返回未删除的试听记录", () => {
  const data = dataWith({ trials: [
    { id: "t1", name: "小明", grade: "三年级", status: "待跟进" },
    { id: "t2", name: "小红", grade: "初一", status: "已联系", isDeleted: true },
    { id: "t3", name: "小刚", grade: "初二", status: "已报名", deletedAt: 123 }
  ] });
  assert.deepEqual(store.listTrials(data).map((t) => t.id), ["t1"]);
});

test("首页下一节：跳过已结/已结束/请假，取第一条未结束的待上课", () => {
  const lessons = [
    { id: "a", status: "completed", start: "09:00", end: "10:00" },
    { id: "b", status: "planned", start: "10:30", end: "11:30" },
    { id: "c", status: "planned", start: "13:30", end: "15:00" },
    { id: "d", status: "leave", start: "15:30", end: "16:30" },
    { id: "e", status: "planned", start: "16:30", end: "17:30" }
  ];
  assert.equal(store.findNextLesson(lessons, "14:00").id, "c");
});

test("首页下一节：今日课程全部结束或已结时返回 null", () => {
  const lessons = [
    { id: "a", status: "completed", start: "15:00", end: "16:00" },
    { id: "b", status: "planned", start: "10:00", end: "11:00" }
  ];
  assert.equal(store.findNextLesson(lessons, "14:00"), null);
});

test("底部 tab 栏：五项都有灰/蓝图标且文件存在", () => {
  const fs = require("fs");
  const path = require("path");
  const app = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app.json"), "utf8"));
  assert.equal(app.tabBar.list.length, 5);
  app.tabBar.list.forEach((item) => {
    assert.ok(item.iconPath, item.text + " 缺 iconPath");
    assert.ok(item.selectedIconPath, item.text + " 缺 selectedIconPath");
    assert.ok(fs.existsSync(path.join(__dirname, "..", item.iconPath)), item.iconPath + " 不存在");
    assert.ok(fs.existsSync(path.join(__dirname, "..", item.selectedIconPath)), item.selectedIconPath + " 不存在");
  });
});

test("hasConflict 忽略已软删的课次", () => {
  const planned = { id: "a", date: "2026-12-10", start: "16:00", end: "17:00", status: "planned" };
  const deleted = { id: "b", date: "2026-12-10", start: "16:00", end: "17:00", status: "planned", isDeleted: true, deletedAt: Date.now() };
  const onlyDeleted = dataWith({ schedule: [deleted] });
  const mixed = dataWith({ schedule: [planned, deleted] });
  assert.equal(store.hasConflict(mixed, { date: "2026-12-10", start: "16:30", end: "17:30" }), true);
  assert.equal(store.hasConflict(onlyDeleted, { date: "2026-12-10", start: "16:30", end: "17:30" }), false);
  assert.equal(store.hasConflict(mixed, { date: "2026-12-10", start: "18:00", end: "19:00" }), false);
  assert.equal(store.hasConflict(mixed, { date: "2026-12-11", start: "16:30", end: "17:30" }), false);
});

test("lastLessonDate 返回某学生最近一次课次日期，无记录返回 null", () => {
  const data = dataWith({
    lessons: [
      { id: "l1", studentId: "s1", date: "2026-12-01" },
      { id: "l2", studentId: "s1", date: "2026-12-10" },
      { id: "l3", studentId: "s1", date: "2026-12-05" },
      { id: "l4", studentId: "s2", date: "2026-12-08" },
    ],
  });
  assert.equal(store.lastLessonDate(data, "s1"), "2026-12-10");
  assert.equal(store.lastLessonDate(data, "s2"), "2026-12-08");
  assert.equal(store.lastLessonDate(data, "s3"), null);
});

test("lastLessonDate 忽略已软删的课次记录", () => {
  const data = dataWith({
    lessons: [
      { id: "l1", studentId: "s1", date: "2026-12-10", isDeleted: true, deletedAt: Date.now() },
      { id: "l2", studentId: "s1", date: "2026-12-03" },
    ],
  });
  assert.equal(store.lastLessonDate(data, "s1"), "2026-12-03");
});

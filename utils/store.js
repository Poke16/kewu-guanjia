// 数据层：本地存储为主，云开发同步为辅（见 utils/cloud.js）。
// v3 迁移只补齐缺失字段，不清理或覆盖已有数据。
const STORAGE_KEY = "kewu-guanjia-v1"
const VERSION_KEY = "kewu-guanjia-data-version"
const SETTINGS_KEY = "kewu-guanjia-settings-v1"
const TEMPLATES_KEY = "kewu-guanjia-templates-v1"
let lastDataReadFailed = false
const DATA_VERSION = 3
const COLLECTIONS = ["students", "lessons", "schedule", "income", "feedbacks", "trials", "scores", "leaves", "exams"]
const SOFT_DELETE_COLLECTIONS = ["students", "lessons", "schedule", "income", "feedbacks", "trials", "scores", "leaves", "exams"]
const TEMPLATE_CATEGORIES = ["确认上课", "请假回复", "续费提醒", "催费", "节日问候", "课后反馈"]
const GRADE_OPTIONS = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级", "初一", "初二", "初三"];
// 全小程序时间统一按北京时间 (Asia/Shanghai, UTC+8, 无夏令时) 计算, 不依赖设备本地时区。
// 设备在其他时区打开时, “今天/明天/当前月” 仍以北京时间为准。
// 实现: 取当前毫秒时间戳加 8 小时, 再用 UTC 取值读出北京时间的年月日, 与设备时区无关。
var BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
function pad2(n) { return String(n).padStart(2, "0") }
function beijingParts(timestamp) {
  var shifted = new Date((timestamp === undefined ? Date.now() : timestamp) + BEIJING_OFFSET_MS)
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate(), weekday: shifted.getUTCDay() }
}
function formatDateParts(parts) {
  return parts.year + "-" + pad2(parts.month) + "-" + pad2(parts.day)
}
function parseDateParts(dateStr) {
  var p = String(dateStr || "").split("-")
  return { year: Number(p[0]) || 0, month: Number(p[1]) || 0, day: Number(p[2]) || 0 }
}
function localDate(offset) {
  var parts = beijingParts()
  if (!offset) return formatDateParts(parts)
  return addDays(formatDateParts(parts), offset)
}
function addDays(dateStr, days) {
  var parts = parseDateParts(dateStr)
  var shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day) + (days || 0) * 24 * 60 * 60 * 1000)
  return formatDateParts({ year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() })
}
function weekdayOf(dateStr) {
  var parts = parseDateParts(dateStr)
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
}
function shiftMonthKey(monthKey, delta) {
  var p = String(monthKey || "").split("-")
  var total = (Number(p[0]) || 0) * 12 + ((Number(p[1]) || 0) - 1) + (delta || 0)
  var year = Math.floor(total / 12)
  var month = total - year * 12 + 1
  return year + "-" + pad2(month)
}
function formatBeijingTime(timestamp) {
  var shifted = new Date((timestamp === undefined ? Date.now() : timestamp) + BEIJING_OFFSET_MS)
  var parts = { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() }
  return formatDateParts(parts) + " " + pad2(shifted.getUTCHours()) + ":" + pad2(shifted.getUTCMinutes())
}
function emptyData() {
  return { students: [], lessons: [], schedule: [], income: [], feedbacks: [], trials: [], scores: [], leaves: [], exams: [] }
}
function ensureData(data) {
  const base = emptyData()
  if (!data || typeof data !== "object") return base
  COLLECTIONS.forEach(function (key) { if (!Object.prototype.hasOwnProperty.call(data, key)) data[key] = base[key] })
  return data
}
function fillMissing(target, defaults) {
  if (!target || typeof target !== "object") return
  Object.keys(defaults).forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(target, key)) target[key] = defaults[key]
  })
}
function migrateData(data) {
  data = ensureData(data)
  SOFT_DELETE_COLLECTIONS.forEach(function (name) {
    if (!Array.isArray(data[name])) return
    data[name].forEach(function (item) {
      fillMissing(item, { isDeleted: false, deletedAt: null, deletedWithStudentId: null })
    })
  })
  if (Array.isArray(data.income)) {
    data.income.forEach(function (item) {
      fillMissing(item, { paymentStatus: "paid", paidAt: null })
    })
  }
  if (Array.isArray(data.leaves)) {
    data.leaves.forEach(function (item) {
      fillMissing(item, { makeupStatus: "pending", makeupScheduleId: null })
      fillMissing(item, { leaveHandlingMethod: "makeup" })
      fillMissing(item, { makeupDate: null })
      fillMissing(item, { nextTermMakeup: false })
      fillMissing(item, { refundAmount: 0 })
      fillMissing(item, { refundIncomeId: null })
      fillMissing(item, { processingStatus: item.makeupStatus === "completed" ? "completed" : "pendingMakeup" })

      // 旧记录若已有顺延排课，只补回原排课日期，不改排课或请假日期。
      if (item.makeupDate == null && item.makeupScheduleId) {
        const linked = Array.isArray(data.schedule) ? data.schedule.find(function (schedule) { return schedule.id === item.makeupScheduleId }) : null
        if (linked && linked.date) item.makeupDate = linked.date
      }
    })
  }
  return data
}
// v3 只补字段：旧版本数据、未知版本数据均不得被清空或覆盖。
function migrateIfNeeded(data) {
  try {
    const version = wx.getStorageSync(VERSION_KEY)
    if (version === DATA_VERSION) return false
    if (version !== 2 && version !== undefined && version !== null && version !== "") return false
    const stored = arguments.length ? data : wx.getStorageSync(STORAGE_KEY)
    if (stored && typeof stored === "object") wx.setStorageSync(STORAGE_KEY, migrateData(stored))
    wx.setStorageSync(VERSION_KEY, DATA_VERSION)
    return true
  } catch (err) { return false }
}
function getData() {
  let data
  try {
    data = wx.getStorageSync(STORAGE_KEY)
    lastDataReadFailed = false
  } catch (err) {
    lastDataReadFailed = true
    return emptyData()
  }
  if (data !== "" && data !== undefined && data !== null && (typeof data !== "object" || Array.isArray(data))) {
    if (typeof data !== "object") {
      try { wx.setStorageSync(STORAGE_KEY + "-corrupt-backup", data) } catch (err) {}
    }
    lastDataReadFailed = true
    return emptyData()
  }
  migrateIfNeeded(data)
  if (data === "" || data === undefined || data === null) { data = emptyData(); saveData(data) }
  data = ensureData(data)
  return data
}
function saveData(data) {
  if (lastDataReadFailed) return data
  try { wx.setStorageSync(STORAGE_KEY, data) } catch (err) {}
  try { const cloud = require("./cloud.js"); cloud.syncAll(data) } catch (err) {}
  return data
}

function emptySettings() {
  return {
    subject: "",
    teacherName: "老师",
    signature: "老师",
    cloudEnvId: "",
    tomorrowTemplateId: "",
    renewalTemplateId: "",
    classReminderTemplateId: "",
    classReminderEnabled: false,
    subscribePrompted: false,
    subscribeRejected: false
  }
}
function normalizeSettings(settings) {
  const result = emptySettings()
  if (!settings || typeof settings !== "object") return result
  if (typeof settings.subject === "string") result.subject = settings.subject.trim()
  if (typeof settings.teacherName === "string" && settings.teacherName.trim()) result.teacherName = settings.teacherName.trim()
  if (typeof settings.signature === "string" && settings.signature.trim()) result.signature = settings.signature.trim()
  else result.signature = result.teacherName
  if (typeof settings.cloudEnvId === "string") result.cloudEnvId = settings.cloudEnvId.trim()
  if (typeof settings.tomorrowTemplateId === "string") result.tomorrowTemplateId = settings.tomorrowTemplateId.trim()
  if (typeof settings.renewalTemplateId === "string") result.renewalTemplateId = settings.renewalTemplateId.trim()
  if (typeof settings.classReminderTemplateId === "string") result.classReminderTemplateId = settings.classReminderTemplateId.trim()
  result.classReminderEnabled = settings.classReminderEnabled === true
  result.subscribePrompted = settings.subscribePrompted === true
  result.subscribeRejected = settings.subscribeRejected === true
  return result
}
function getSettings() {
  try {
    return normalizeSettings(wx.getStorageSync(SETTINGS_KEY))
  } catch (err) {
    return emptySettings()
  }
}
function saveSettings(settings) {
  const normalized = normalizeSettings(settings)
  try { wx.setStorageSync(SETTINGS_KEY, normalized) } catch (err) {}
  if (typeof getApp === "function") {
    const app = getApp()
    if (app && app.globalData) app.globalData.subject = normalized.subject
  }
  return normalized
}
function getTemplates() {
  try {
    const stored = wx.getStorageSync(TEMPLATES_KEY)
    if (Array.isArray(stored)) return stored
    wx.setStorageSync(TEMPLATES_KEY, [])
    return []
  } catch (err) {
    return []
  }
}
function saveTemplates(templates) {
  const saved = Array.isArray(templates) ? templates : []
  try { wx.setStorageSync(TEMPLATES_KEY, saved) } catch (err) {}
  return saved
}
function addTemplate(template) {
  const now = new Date().toISOString()
  const item = Object.assign({}, template, {
    id: makeId("tpl"),
    createdAt: now,
    updatedAt: now
  })
  return saveTemplates(getTemplates().concat([item]))
}
function updateTemplate(id, changes) {
  const templates = getTemplates()
  const index = templates.findIndex(function (item) { return item.id === id })
  if (index < 0) return templates
  templates[index] = Object.assign({}, templates[index], changes, { updatedAt: new Date().toISOString() })
  return saveTemplates(templates)
}
function deleteTemplate(id) {
  return saveTemplates(getTemplates().filter(function (item) { return item.id !== id }))
}
function shouldRequestSubscribe(settings) {
  settings = normalizeSettings(settings)
  return (settings.tomorrowTemplateId !== "" || settings.renewalTemplateId !== "") &&
    !settings.subscribePrompted && !settings.subscribeRejected
}
function updateData(updater) {
  const data = getData()
  updater(data)
  return saveData(data)
}
let idCounter = 0
function makeId(prefix) {
  idCounter += 1
  return String(prefix || "") + Date.now() + "-" + idCounter + "-" + Math.floor(Math.random() * 1000000000)
}
function formatMoney(value) {
  return "¥" + Number(value || 0).toLocaleString("zh-CN")
}
// ---- 续费预测 / 出勤 / 作业 ----
function weeklyFrequency(studentId, data) {
  const today = localDate()
  const since = addDays(today, -28)
  const futureLimit = addDays(today, 28)
  const includesStudent = function (item) { return lessonStudentIds(item).indexOf(studentId) !== -1 }
  const recent = data.lessons.filter(function (l) { return !isDeleted(l) && l.studentId === studentId && l.confirmed && l.date >= since && l.date <= today })
  if (recent.length > 0) return recent.length / 4
  const planned = data.schedule.filter(function (s) {
    return !isDeleted(s) && s.status !== "leave" && s.status !== "cancelled" &&
      includesStudent(s) && s.date >= since && s.date <= today
  })
  if (planned.length > 0) return planned.length / 4
  const future = data.schedule.filter(function (s) {
    return !isDeleted(s) && s.status === "planned" && includesStudent(s) && s.date > today && s.date <= futureLimit
  })
  if (future.length > 0) return future.length / 4
  return 0
}
function predictRunOut(student, data) {
  const remaining = Number(student.remaining || 0)
  const perWeek = weeklyFrequency(student.id, data)
  if (remaining <= 0) return { perWeek: perWeek, daysLeft: 0, date: localDate(), level: "red" }
  if (!perWeek || perWeek <= 0) return { perWeek: 0, daysLeft: null, date: null, level: "none" }
  const days = Math.ceil((remaining / perWeek) * 7)
  const level = days <= 7 ? "red" : (days <= 14 ? "yellow" : "none")
  return { perWeek: perWeek, daysLeft: days, date: addDays(localDate(), days), level: level }
}
function leaveStats(studentId, data) {
  const leaves = data.leaves.filter(function (l) { return !isDeleted(l) && l.studentId === studentId })
  const attended = data.lessons.filter(function (l) { return !isDeleted(l) && l.studentId === studentId && l.confirmed }).length
  const total = attended + leaves.length
  const rate = total === 0 ? 100 : Math.round((attended / total) * 100)
  return { leaveCount: leaves.length, attended: attended, total: total, rate: rate }
}
function homeworkRate(studentId, data) {
  const marked = data.lessons.filter(function (l) { return !isDeleted(l) && l.studentId === studentId && (l.homeworkDone === "done" || l.homeworkDone === "todo") })
  const done = marked.filter(function (l) { return l.homeworkDone === "done" }).length
  const rate = marked.length === 0 ? null : Math.round((done / marked.length) * 100)
  return { done: done, total: marked.length, rate: rate }
}
function hasConflict(data, item, excludeId) {
  return data.schedule.some(function (s) {
    return s.id !== excludeId && !isDeleted(s) && s.date === item.date && item.start < s.end && item.end > s.start
  })
}
// ---- 排课 / 请假 / 明日 / 对账 ----
function lastLessonDate(data, studentId) {
  const lessons = (data && Array.isArray(data.lessons)) ? data.lessons : []
  let latest = null
  lessons.forEach(function (lesson) {
    if (isDeleted(lesson) || lesson.studentId !== studentId || !lesson.date) return
    if (!latest || lesson.date > latest) latest = lesson.date
  })
  return latest
}
function lessonStudentIds(item) {
  if (!item) return []
  if (Array.isArray(item.studentIds) && item.studentIds.length) return item.studentIds.slice()
  return item.studentId ? [item.studentId] : []
}
function lessonStudentNames(item) {
  if (!item) return []
  if (Array.isArray(item.studentNames) && item.studentNames.length) return item.studentNames.slice()
  return item.studentName ? [item.studentName] : []
}
function lessonGroupLabel(item) {
  const count = lessonStudentIds(item).length
  return count > 1 ? "小组课·" + count + "人" : "一对一"
}
function lessonTotalPrice(item) {
  const ids = lessonStudentIds(item)
  if (!ids.length) return 0
  if (item.studentPrices && typeof item.studentPrices === "object") {
    let total = 0
    let hasPrice = false
    ids.forEach(function (id) {
      const value = Number(item.studentPrices[id])
      if (Number.isFinite(value)) { total += value; hasPrice = true }
    })
    if (hasPrice) return total
  }
  return Number(item.price) || 0
}
function findNextLesson(lessons, nowTime) {
  return lessons.find((item) => item.status === "planned" && item.end > nowTime) || null
}
function generateWeekly(data, opts) {
  const created = []; const skipped = []
  const weekdays = Array.isArray(opts.weekdays) && opts.weekdays.length ? opts.weekdays : [opts.weekday]
  weekdays.forEach(function (weekday) {
    let cursor = opts.startDate
    while (weekdayOf(cursor) !== weekday) cursor = addDays(cursor, 1)
    const totalWeeks = Math.min(Number(opts.weeks) || (opts.until ? 52 : 0), 52)
    for (let i = 0; i < totalWeeks; i++) {
      const date = cursor
      if (opts.until && date > opts.until) break
      const item = { id: makeId("p"), studentId: opts.studentId, date: date, start: opts.start, end: opts.end, topic: opts.topic || "", status: "planned", repeat: true, studentName: opts.studentName || "", price: opts.price || 0, batchId: opts.batchId || null, studentIds: opts.studentIds || null, studentNames: opts.studentNames || null, studentPrices: opts.studentPrices || null }
      if (hasConflict(data, item, null)) { skipped.push({ date: date, reason: "时间冲突" }) }
      else { data.schedule.push(item); created.push(item) }
      cursor = addDays(cursor, 7)
    }
  })
  return { created: created, skipped: skipped }
}
function deleteBatch(data, batchId) {
  if (!data || !batchId || !Array.isArray(data.schedule)) return 0
  let count = 0
  data.schedule.forEach(function (item) {
    if (item.batchId === batchId && item.status !== "completed" && !isDeleted(item)) { markSoftDeleted(item, Date.now()); count++ }
  })
  return count
}
function checkMakeupConflict(data, dateOrItem, startOrExclude, end, excludeId) {
  const schedule = data && Array.isArray(data.schedule) ? data.schedule : []
  let item
  if (typeof dateOrItem === "string") item = { date: dateOrItem, start: startOrExclude || "", end: end || "", }
  else item = dateOrItem || {}
  if (startOrExclude !== undefined && dateOrItem && typeof dateOrItem === "object") excludeId = startOrExclude
  const excluded = excludeId || (item && item.excludeId) || null
  return schedule.some(function (s) {
    if ((Array.isArray(excluded) ? excluded.indexOf(s.id) !== -1 : s.id === excluded) || isDeleted(s)) return false
    if (!item.date || s.date !== item.date) return false
    if (!item.start || !item.end || !s.start || !s.end) return item.date === s.date
    return item.start < s.end && item.end > s.start
  })
}
function applyLeaveHandling(data, sourceId, method, options) {
  if (!data || !Array.isArray(data.schedule) || !Array.isArray(data.leaves)) return { ok: false, message: "数据异常" }
  options = options || {}
  if (typeof method === "object") { options = method; method = options.leaveHandlingMethod || options.method }
  method = method || options.leaveHandlingMethod || "makeup"
  let scheduleItem = data.schedule.find(function (item) { return item.id === sourceId })
  let lessonItem = !scheduleItem && Array.isArray(data.lessons) ? data.lessons.find(function (item) { return item.id === sourceId }) : null
  const leaveStudentId = options.studentId || (scheduleItem ? scheduleItem.studentId : null) || (lessonItem ? lessonItem.studentId : null)
  let leave = data.leaves.find(function (item) {
    return item.id === sourceId
      || (item.scheduleId === sourceId && item.studentId === leaveStudentId)
      || (item.lessonId === sourceId && item.studentId === leaveStudentId)
  })
  if (leave && !scheduleItem && leave.scheduleId) {
    scheduleItem = data.schedule.find(function (item) { return item.id === leave.scheduleId })
  }
  if (leave && !lessonItem && leave.lessonId && Array.isArray(data.lessons)) {
    lessonItem = data.lessons.find(function (item) { return item.id === leave.lessonId })
  }
  if (!leave && !scheduleItem && !lessonItem) return { ok: false, message: "未找到请假课程" }
  const existingMakeup = leave && leave.makeupScheduleId
    ? data.schedule.find(function (item) { return item.id === leave.makeupScheduleId })
    : null
  if (existingMakeup && existingMakeup.status === "completed") {
    return { ok: false, message: "补课已上完，不能再改处理方式" }
  }
  if (leave && leave.processingStatus !== "cancelled" && leave.processingStatus !== "refundCompleted"
    && (leave.makeupStatus === "completed" || leave.processingStatus === "completed")) {
    return { ok: false, message: "补课已上完，不能再改处理方式" }
  }
  if (method !== "makeup" && method !== "refund" && method !== "cancel") return { ok: false, message: "不支持的请假处理方式" }

  const nextTermMakeup = method === "makeup" && options.nextTermMakeup === true
  const makeupDate = options.makeupDate || (leave && leave.makeupDate)
  const refundAmount = Number(options.refundAmount)
  if (method === "makeup" && !nextTermMakeup && !makeupDate) {
    return { ok: false, message: "请选择补课日期或下学期再补" }
  }
  const sourceItem = scheduleItem || lessonItem
  if (method === "makeup" && !nextTermMakeup && sourceItem) {
    const excludeIds = scheduleItem ? [scheduleItem.id] : []
    if (leave && leave.makeupScheduleId) excludeIds.push(leave.makeupScheduleId)
    const conflict = checkMakeupConflict(data, { date: makeupDate, start: sourceItem.start, end: sourceItem.end }, excludeIds)
    if (conflict) return { ok: false, message: "补课时间冲突：" + makeupDate + " " + sourceItem.start + "-" + sourceItem.end }
  }
  if (method === "refund" && (!Number.isFinite(refundAmount) || refundAmount <= 0)) {
    return { ok: false, message: "请输入有效退款金额" }
  }

  if (!leave) {
    const source = scheduleItem || lessonItem
    leave = {
      id: makeId("lv"), studentId: leaveStudentId, scheduleId: scheduleItem ? scheduleItem.id : null,
      lessonId: lessonItem ? lessonItem.id : null,
      date: source.date, reason: options.reason || "", createdAt: localDate(),
      makeupStatus: "pending", makeupScheduleId: null
    }
    data.leaves.push(leave)
  }
  if (scheduleItem && !leave.studentId) leave.studentId = scheduleItem.studentId
  if (scheduleItem) leave.scheduleId = leave.scheduleId || scheduleItem.id
  if (lessonItem && !leave.lessonId) leave.lessonId = lessonItem.id
  const wasRefunded = leave.processingStatus === "refundCompleted" || leave.leaveHandlingMethod === "refund"
  const reuseMakeup = method === "makeup" && !nextTermMakeup && existingMakeup && !isDeleted(existingMakeup)
  if (existingMakeup && !isDeleted(existingMakeup) && !reuseMakeup) markSoftDeleted(existingMakeup)
  if (!reuseMakeup) leave.makeupScheduleId = null
  if (method !== "refund" && leave.refundIncomeId) {
    const refundIncome = Array.isArray(data.income)
      ? data.income.find(function (item) { return item.id === leave.refundIncomeId })
      : null
    if (refundIncome && !isDeleted(refundIncome)) markSoftDeleted(refundIncome)
    leave.refundIncomeId = null
    leave.refundAmount = 0
  }
  leave.leaveHandlingMethod = method
  leave.refundAmount = Number(leave.refundAmount || 0)
  leave.nextTermMakeup = leave.nextTermMakeup === true
  if (!Object.prototype.hasOwnProperty.call(leave, "refundIncomeId")) leave.refundIncomeId = null
  const scheduleStudentIds = scheduleItem ? lessonStudentIds(scheduleItem) : []
  const allStudentsOnLeave = scheduleItem && scheduleStudentIds.length > 0 && scheduleStudentIds.every(function (studentId) {
    return data.leaves.some(function (item) { return !isDeleted(item) && item.scheduleId === scheduleItem.id && item.studentId === studentId })
  })

  if (method === "makeup") {
    if (nextTermMakeup) {
      leave.nextTermMakeup = true
      leave.makeupDate = null
    } else {
      leave.nextTermMakeup = false
      leave.makeupDate = makeupDate
      if (reuseMakeup) {
        existingMakeup.date = makeupDate
      } else if (scheduleItem) {
        const makeupStudent = Array.isArray(data.students) ? data.students.find(function (s) { return s.id === leave.studentId }) : null
        const makeupItem = {
          id: makeId("p"),
          studentId: leave.studentId || scheduleItem.studentId,
          studentName: makeupStudent ? makeupStudent.name : scheduleItem.studentName,
          date: makeupDate,
          start: scheduleItem.start,
          end: scheduleItem.end,
              topic: scheduleItem.topic || "课程",
          status: "planned",
          price: makeupStudent && makeupStudent.price !== undefined ? makeupStudent.price : (scheduleItem.price || 0),
          studentIds: [leave.studentId || scheduleItem.studentId],
          studentNames: [makeupStudent ? makeupStudent.name : scheduleItem.studentName],
          makeupForLeaveId: leave.id,
          makeupSourceScheduleId: scheduleItem.id,
          makeupSourceDate: scheduleItem.date,
          makeupLabel: "补 " + Number(scheduleItem.date.slice(5, 7)) + "月" + Number(scheduleItem.date.slice(8, 10)) + "日请假的课",
          makeup: true
        }
        makeupItem.studentPrices = {}
        makeupItem.studentPrices[makeupItem.studentId] = makeupItem.price
        data.schedule.push(makeupItem)
        leave.makeupScheduleId = makeupItem.id
      }
    }
    const makeupCompleted = !wasRefunded && (reuseMakeup && existingMakeup.status === "completed")
    leave.makeupStatus = makeupCompleted ? "completed" : "pending"
    leave.processingStatus = makeupCompleted ? "completed" : "pendingMakeup"
    if (scheduleItem && allStudentsOnLeave) scheduleItem.status = "leave"
  } else if (method === "refund") {
    leave.refundAmount = refundAmount
    leave.makeupDate = null
    leave.nextTermMakeup = false
    leave.makeupStatus = "completed"
    leave.processingStatus = "refundCompleted"
    const refundIncome = leave.refundIncomeId && Array.isArray(data.income)
      ? data.income.find(function (item) { return item.id === leave.refundIncomeId })
      : null
    if (refundIncome) {
      refundIncome.amount = -refundAmount
    } else {
      const refundId = makeId("i")
      leave.refundIncomeId = refundId
      if (!Array.isArray(data.income)) data.income = []
      data.income.unshift({
        id: refundId, studentId: leave.studentId,
        studentName: (Array.isArray(data.students) && data.students.find(function (student) { return student.id === leave.studentId }) || {}).name
          || (scheduleItem ? scheduleItem.studentName : (options.studentName || "")),
        lessonId: leave.lessonId || null, date: localDate(), amount: -refundAmount, type: "refund", refundType: true,
        refundForLeaveId: leave.id, paymentStatus: "paid", paidAt: new Date().toISOString(),
        note: "退款（请假退费）"
      })
    }
    if (scheduleItem && allStudentsOnLeave) scheduleItem.status = "cancelled"
  } else if (method === "cancel") {
    leave.makeupStatus = "completed"
    leave.makeupDate = null
    leave.nextTermMakeup = false
    leave.processingStatus = "cancelled"
    if (scheduleItem && allStudentsOnLeave) scheduleItem.status = "cancelled"
  }
  leave.reason = leave.reason || options.reason || ""
  return { ok: true, leave: leave }
}
function confirmLesson(data, scheduleId) {
  if (!data || !Array.isArray(data.schedule) || !Array.isArray(data.lessons) || !Array.isArray(data.students) || !Array.isArray(data.income) || !Array.isArray(data.leaves)) return { ok: false, message: "数据异常" }
  const lesson = data.schedule.find(function (item) { return item.id === scheduleId })
  if (!lesson) return { ok: false, message: "未找到课程" }
  if (lesson.makeupForLeaveId) {
    const leave = data.leaves.find(function (item) { return item.id === lesson.makeupForLeaveId })
    if (!leave || isDeleted(leave)
      || leave.processingStatus === "refundCompleted"
      || leave.processingStatus === "cancelled"
      || (leave.processingStatus !== "cancelled" && (leave.makeupStatus === "completed" || leave.processingStatus === "completed"))
      || leave.makeupScheduleId !== lesson.id) {
      return { ok: false, message: "该补课已作废" }
    }
  }
  if (isDeleted(lesson)) return { ok: false, message: "课程已删除" }
  if (lesson.status === "completed") return { ok: false, message: "该课已确认" }
  const studentIds = lessonStudentIds(lesson)
  const onLeaveIds = data.leaves.filter(function (item) { return !isDeleted(item) && item.scheduleId === lesson.id }).map(function (item) { return item.studentId })
  const participants = studentIds.filter(function (id) { return onLeaveIds.indexOf(id) === -1 })
  if (!participants.length) return { ok: false, message: "该节课学生均已请假，无需确认" }
  const blocked = []
  const attending = []
  participants.forEach(function (studentId) {
    const student = data.students.find(function (item) { return item.id === studentId })
    if (!student || !(Number(student.remaining) > 0)) blocked.push(student ? student.name : "未知学生")
    else attending.push(student)
  })
  if (blocked.length) return { ok: false, message: blocked.join("、") + "剩余课时不足，请先充值课时。" }
  const records = []
  const incomes = []
  attending.forEach(function (student) {
    const price = lesson.studentPrices && Number(lesson.studentPrices[student.id]) >= 0 ? Number(lesson.studentPrices[student.id]) : (Number(student.price) || Number(lesson.price) || 0)
    const record = {
      id: makeId("l"), studentId: student.id, studentName: student.name, date: lesson.date,
      start: lesson.start, end: lesson.end, amount: price, status: "pending",
      topic: lesson.topic, performance: "课堂认真投入，能够积极完成学习任务。",
      homework: "复习本节课内容，并完成配套练习。", confirmed: true,
      makeup: lesson.makeup || false, makeupForLeaveId: lesson.makeupForLeaveId || null, makeupSourceScheduleId: lesson.makeupSourceScheduleId || null, makeupSourceDate: lesson.makeupSourceDate || null, makeupLabel: lesson.makeupLabel || null,
      studentIds: lessonStudentIds(lesson), studentNames: lessonStudentNames(lesson)
    }
    student.remaining -= 1
    student.consumed = (Number(student.consumed) || 0) + 1
    data.lessons.unshift(record)
    records.push(record)
    const income = { id: makeId("i"), lessonId: record.id, studentId: student.id, studentName: student.name, lessonCount: 1, date: lesson.date, amount: price, type: "lesson", paymentStatus: "paid", paidAt: new Date().toISOString(), note: student.name + "课时收入" }
    data.income.unshift(income)
    incomes.push(income)
  })
  lesson.status = "completed"
  if (lesson.makeupForLeaveId) markMakeupCompleted(data, lesson.makeupForLeaveId)
  return { ok: true, records: records, incomes: incomes, students: attending.map(function (item) { return item.name }) }
}
function markLeave(data, scheduleId, reason, options) {
  const opts = options && typeof options === "object" ? Object.assign({ reason: reason || "" }, options) : { reason: reason || "" }
  if (opts.leaveHandlingMethod) return applyLeaveHandling(data, scheduleId, opts.leaveHandlingMethod, opts)
  if (opts.method) return applyLeaveHandling(data, scheduleId, opts.method, opts)
  if (opts.makeupDate || opts.nextTermMakeup) return applyLeaveHandling(data, scheduleId, "makeup", opts)
  if (opts.refundAmount !== undefined) return applyLeaveHandling(data, scheduleId, "refund", opts)
  // 旧调用兼容：不再自动顺延一周，默认下学期再补。
  return applyLeaveHandling(data, scheduleId, "makeup", Object.assign(opts, { nextTermMakeup: true }))
}
function tomorrowLessons(data, dateStr) {
  return data.schedule.filter(function (s) {
    return s.date === dateStr && !isDeleted(s) && s.deletedAt == null &&
      s.status !== "cancelled" && s.status !== "leave" && s.status !== "completed"
  }).sort(function (a, b) { return a.start.localeCompare(b.start) })
}
function buildTomorrowMessage(data, dateStr) {
  const list = tomorrowLessons(data, dateStr)
  if (list.length === 0) return "明天暂无课程安排。"
  const lines = ["【明日上课确认】" + dateStr + "，共 " + list.length + " 节课："]
  list.forEach(function (item, index) {
    const student = data.students.find(function (s) { return s.id === item.studentId }) || {}
    lines.push((index + 1) + ". " + item.start + "-" + item.end + " " + (student.name || "") + (item.topic ? " " + item.topic : "") + "，请确认是否正常上课。")
  })
  lines.push("—— " + getSettings().signature)
  return lines.join(String.fromCharCode(10))
}
// ---- 月度对账单 / 看板 / 备份 ----
function monthlyStatement(data, month) {
  const lessons = data.lessons.filter(function (l) { return !isDeleted(l) && l.confirmed && l.date && l.date.indexOf(month) === 0 })
  const items = data.income.filter(function (it) { return !isDeleted(it) && it.date && it.date.indexOf(month) === 0 })
  const total = netIncome(items)
  const byMap = {}
  items.forEach(function (it) {
    const student = data.students.find(function (s) { return s.id === it.studentId }) || {}
    const name = student.name || "未命名"
    if (!byMap[name]) byMap[name] = { name: name, lessons: 0, amount: 0 }
    const amount = Number(it.amount || 0)
    byMap[name].amount += (it.type === "refund" || it.refundType === true) ? (amount < 0 ? amount : -amount) : amount
  })
  lessons.forEach(function (l) {
    const student = data.students.find(function (s) { return s.id === l.studentId }) || {}
    const name = student.name || "未命名"
    if (!byMap[name]) byMap[name] = { name: name, lessons: 0, amount: 0 }
    byMap[name].lessons += 1
  })
  const byStudent = Object.keys(byMap).map(function (k) { return byMap[k] }).sort(function (a, b) { return b.amount - a.amount })
  return { month: month, lessons: lessons.length, total: total, byStudent: byStudent }
}
function dashboardStats(data, month) {
  const active = data.students.filter(function (s) { return !isDeleted(s) && s.archived !== true && s.status !== "archived" })
  const renewalCount = active.filter(function (s) { return Number(s.remaining || 0) <= 3 }).length
  const series = []
  const firstMonthKey = shiftMonthKey(month, -5)
  for (let i = 5; i >= 0; i--) {
    const m = shiftMonthKey(month, -i)
    const income = netIncome(data.income.filter(function (it) { return it.date && it.date.indexOf(m) === 0 }))
    const lessons = data.lessons.filter(function (l) { return !isDeleted(l) && l.confirmed && l.date && l.date.indexOf(m) === 0 }).length
    series.push({ month: m, income: income, lessons: lessons })
  }
  const refunds = data.income.filter(function (it) {
    return !isDeleted(it) && (it.type === "refund" || it.refundType === true)
      && it.date && it.date >= firstMonthKey && it.date.slice(0, 7) <= month
  }).slice().sort(function (a, b) { return b.date.localeCompare(a.date) })
  const cur = monthlyStatement(data, month)
  const newCount = active.filter(function (s) { return s.createdAt && s.createdAt.indexOf(month) === 0 }).length
  return { month: month, activeCount: active.length, newCount: newCount, consumed: cur.lessons, totalIncome: cur.total, renewalCount: renewalCount, series: series, refunds: refunds }
}
function exportData(data) {
  const copy = JSON.parse(JSON.stringify(data))
  return { app: "kewu-guanjia", version: DATA_VERSION, exportedAt: localDate(), data: copy }
}
function importData(parsed) {
  if (!parsed || typeof parsed !== "object") throw new Error("备份文件格式不正确")
  const raw = parsed.data || parsed
  if (!raw || !Array.isArray(raw.students) || !Array.isArray(raw.lessons) || !Array.isArray(raw.schedule)) throw new Error("备份文件格式不正确：缺少学生、课程记录或排课数据")
  const data = ensureData(raw)
  lastDataReadFailed = false
  return data
}
function convertTrial(data, trialId) {
  const trial = data.trials.find(function (t) { return t.id === trialId })
  if (!trial || isDeleted(trial) || trial.status !== "已报名" || trial.convertedStudentId) return null
  const student = { id: makeId("s"), name: trial.name, subject: getSettings().subject, status: "active", grade: trial.grade || "", phone: trial.parentPhone || "", remaining: 0, totalLessons: 0, consumed: 0, price: trial.price || 0, goal: trial.goal || "", tags: [], createdAt: localDate() }
  data.students.push(student)
  trial.convertedStudentId = student.id
  return student
}
function formatForecastText(forecast) {
  if (!forecast || !forecast.date) return "暂无排课，无法预测"
  return "预计 " + Number(forecast.date.slice(5, 7)) + "月" + Number(forecast.date.slice(8, 10)) + "日用完"
}

function isDeleted(item) {
  return !!item && (item.isDeleted === true || (item.deletedAt !== undefined && item.deletedAt !== null))
}
function listUnpaidIncome(data) {
  return (data && Array.isArray(data.income) ? data.income : []).filter(function (item) {
    return !isDeleted(item) && item.paymentStatus === "unpaid"
  })
}
function buildUrgeMessage(income, data) {
  income = income || {}
  data = data || {}
  const student = (Array.isArray(data.students) ? data.students : []).find(function (item) { return item.id === income.studentId }) || {}
  const lesson = (Array.isArray(data.lessons) ? data.lessons : []).find(function (item) { return item.id === income.lessonId }) || {}
  const name = student.name || income.studentName || "同学"
  const amount = formatMoney(income.amount)
  const count = income.lessonCount === undefined || income.lessonCount === null ? "未注明" : income.lessonCount
  const lessonInfo = lesson.date ? lesson.date + (lesson.start ? " " + lesson.start : "") : (income.lessonInfo || "相关课程")
  return "您好，" + name + "的 " + amount + "（" + count + "课时，" + lessonInfo + "）尚未收到，方便时请帮忙安排一下，谢谢！"
}
function netIncome(data) {
  const items = Array.isArray(data) ? data : (data && Array.isArray(data.income) ? data.income : [])
  return items.reduce(function (sum, item) {
    if (!item || isDeleted(item)) return sum
    const amount = Number(item.amount || 0)
    if (item.type === "refund" || item.refundType === true) return sum + (amount < 0 ? amount : -amount)
    return sum + amount
  }, 0)
}
function isRefundedLesson(data, lesson) {
  if (!data || !lesson) return false
  const leaves = Array.isArray(data.leaves) ? data.leaves : []
  return leaves.some(function (leave) {
    if (isDeleted(leave) || leave.leaveHandlingMethod !== "refund" || leave.processingStatus !== "refundCompleted") return false
    if (leave.lessonId) return leave.lessonId === lesson.id
    return leave.date === lesson.date && leave.studentId === lesson.studentId
  })
}
function listMakeupTodos(data) {
  const leaves = data && Array.isArray(data.leaves) ? data.leaves : []
  const students = data && Array.isArray(data.students) ? data.students : []
  const result = leaves.filter(function (leave) {
    return !isDeleted(leave)
      && (!leave.leaveHandlingMethod || leave.leaveHandlingMethod === "makeup")
      && leave.makeupStatus !== "completed"
      && leave.processingStatus !== "refundCompleted"
      && leave.processingStatus !== "cancelled"
  }).map(function (leave) {
    const student = students.find(function (item) { return item.id === leave.studentId }) || {}
    return Object.assign({}, leave, { studentName: leave.studentName || student.name || "" })
  })
  result.near = result.filter(function (leave) { return leave.nextTermMakeup !== true && !!leave.makeupDate })
  result.nextTerm = result.filter(function (leave) { return leave.nextTermMakeup === true })
  result.immediate = result.near
  return result
}
function markMakeupCompleted(data, leaveId) {
  const leave = data && Array.isArray(data.leaves) ? data.leaves.find(function (item) { return item.id === leaveId }) : null
  if (!leave) return false
  leave.makeupStatus = "completed"
  leave.processingStatus = "completed"
  const makeup = leave.makeupScheduleId && Array.isArray(data.schedule)
    ? data.schedule.find(function (item) { return item.id === leave.makeupScheduleId })
    : null
  if (makeup && makeup.status === "planned" && !isDeleted(makeup)) markSoftDeleted(makeup)
  return true
}
function listRecycleBin(data) {
  const result = []
  SOFT_DELETE_COLLECTIONS.forEach(function (name) {
    const items = data && Array.isArray(data[name]) ? data[name] : []
    items.forEach(function (item) {
      if (isDeleted(item)) result.push(Object.assign({ collection: name }, item))
    })
  })
  return result
}
function markSoftDeleted(item, timestamp, studentId) {
  if (!item || typeof item !== "object") return false
  item.isDeleted = true
  item.deletedAt = timestamp === undefined ? Date.now() : timestamp
  if (studentId !== undefined) item.deletedWithStudentId = studentId
  return true
}
function belongsToStudent(item, collection, studentId, data) {
  if (collection === "lessons") return item.studentId === studentId
  if (collection === "schedule") return item.studentId === studentId ||
    (Array.isArray(item.studentIds) && item.studentIds.indexOf(studentId) !== -1)
  if (item.studentId === studentId) return true
  if (collection !== "income") return false
  if (item.lessonId && Array.isArray(data.lessons)) {
    const lesson = data.lessons.find(function (entry) { return entry.id === item.lessonId })
    if (lesson && lesson.studentId === studentId) return true
  }
  if (!item.studentId && item.type === "recharge" && item.studentName && Array.isArray(data.students)) {
    const matches = data.students.filter(function (student) { return student.name === item.studentName })
    return matches.length === 1 && matches[0].id === studentId
  }
  return false
}
function softDelete(data, collection, id, timestamp) {
  if (!data || !SOFT_DELETE_COLLECTIONS.includes(collection) || !Array.isArray(data[collection])) return false
  const item = data[collection].find(function (entry) { return entry.id === id })
  if (!item) return false
  markSoftDeleted(item, timestamp)
  if (collection === "students") {
    SOFT_DELETE_COLLECTIONS.forEach(function (name) {
      if (name === "students" || !Array.isArray(data[name])) return
      data[name].forEach(function (related) {
        if (name === "schedule" && related.status === "completed") return
        if (name === "schedule" && !isDeleted(related) && Array.isArray(related.studentIds) && related.studentIds.indexOf(id) !== -1) {
          const removedIndex = related.studentIds.indexOf(id)
          if (!Array.isArray(related.removedMembers)) related.removedMembers = []
          const originalIndex = removedIndex + related.removedMembers.filter(function (member) {
            return member.index <= removedIndex
          }).length
          related.removedMembers.push({
            studentId: id,
            studentName: Array.isArray(related.studentNames) ? related.studentNames[removedIndex] : item.name,
            price: related.studentPrices && related.studentPrices[id] !== undefined
              ? related.studentPrices[id]
              : (related.studentId === id ? related.price : (item.price || 0)),
            wasPrimaryStudent: related.studentId === id,
            index: originalIndex
          })
          related.studentIds = related.studentIds.filter(function (studentId) { return studentId !== id })
          if (Array.isArray(related.studentNames)) related.studentNames.splice(removedIndex, 1)
          if (related.studentPrices && typeof related.studentPrices === "object") delete related.studentPrices[id]
          if (related.studentId === id && related.studentIds.length) {
            related.studentId = related.studentIds[0]
            const student = Array.isArray(data.students)
              ? data.students.find(function (entry) { return entry.id === related.studentId })
              : null
            related.studentName = related.studentNames && related.studentNames[0] || (student && student.name) || ""
            if (related.studentPrices && related.studentPrices[related.studentId] !== undefined) {
              related.price = related.studentPrices[related.studentId]
            }
          }
          if (!related.studentIds.length && !isDeleted(related)) markSoftDeleted(related, timestamp, id)
          return
        }
        if (belongsToStudent(related, name, id, data) && !isDeleted(related)) markSoftDeleted(related, timestamp, id)
      })
    })
  }
  return true
}
function restoreRecord(data, collection, id) {
  if (!data || !SOFT_DELETE_COLLECTIONS.includes(collection) || !Array.isArray(data[collection])) return false
  const item = data[collection].find(function (entry) { return entry.id === id })
  if (!item) return false
  if (collection === "income" && item.refundForLeaveId) {
    const leave = Array.isArray(data.leaves)
      ? data.leaves.find(function (entry) { return entry.id === item.refundForLeaveId })
      : null
    if (!leave || isDeleted(leave) || leave.refundIncomeId !== item.id) return false
  }
  item.isDeleted = false
  item.deletedAt = null
  item.deletedWithStudentId = null
  item.deletedWithLessonId = null
  if (collection === "students") {
    SOFT_DELETE_COLLECTIONS.forEach(function (name) {
      if (name === "students" || !Array.isArray(data[name])) return
      data[name].forEach(function (related) {
        if (name === "schedule" && Array.isArray(related.removedMembers)) {
          const removed = related.removedMembers.filter(function (member) { return member.studentId === id })
          if (removed.length) {
            if (related.deletedWithStudentId === id) {
              related.isDeleted = false
              related.deletedAt = null
              related.deletedWithStudentId = null
            }
            if (!Array.isArray(related.studentIds)) related.studentIds = []
            if (!Array.isArray(related.studentNames)) related.studentNames = []
            if (!related.studentPrices || typeof related.studentPrices !== "object") related.studentPrices = {}
            removed.sort(function (a, b) { return a.index - b.index }).forEach(function (member) {
              if (related.studentIds.indexOf(id) === -1) {
                const index = Number.isInteger(member.index) && member.index >= 0
                  ? Math.min(member.index, related.studentIds.length)
                  : related.studentIds.length
                related.studentIds.splice(index, 0, id)
                related.studentNames.splice(index, 0, member.studentName || item.name || "")
                related.studentPrices[id] = member.price
              }
              if (member.wasPrimaryStudent) {
                related.studentId = id
                related.studentName = member.studentName || item.name || ""
                related.price = member.price
              }
            })
            related.removedMembers = related.removedMembers.filter(function (member) { return member.studentId !== id })
          }
        }
        if (related.deletedWithStudentId === id) {
          related.isDeleted = false
          related.deletedAt = null
          related.deletedWithStudentId = null
        }
      })
    })
  }
  return true
}
function adjustConfirmedLessonHours(data, lesson, amount) {
  if (!lesson || lesson.confirmed !== true || !Array.isArray(data.students)) return
  const student = data.students.find(function (item) { return item.id === lesson.studentId })
  if (!student) return
  student.remaining = (Number(student.remaining) || 0) + amount
  student.consumed = Math.max(0, (Number(student.consumed) || 0) - amount)
}
function softDeleteLesson(data, id, timestamp) {
  const lesson = data && Array.isArray(data.lessons) ? data.lessons.find(function (item) { return item.id === id }) : null
  const wasDeleted = isDeleted(lesson)
  const deleted = softDelete(data, "lessons", id, timestamp)
  if (deleted && !wasDeleted) {
    adjustConfirmedLessonHours(data, lesson, 1)
    if (Array.isArray(data.income)) {
      data.income.forEach(function (item) {
        if (item.lessonId === id && item.type === "lesson") {
          if (item.deletedWithStudentId === lesson.studentId) {
            item.deletedWithStudentId = null
            item.deletedWithLessonId = id
          } else if (!isDeleted(item)) {
            markSoftDeleted(item, timestamp)
            item.deletedWithLessonId = id
          }
        }
      })
    }
  }
  return deleted
}
function restoreLessonRecord(data, id) {
  const lesson = data && Array.isArray(data.lessons) ? data.lessons.find(function (item) { return item.id === id }) : null
  const wasDeleted = isDeleted(lesson)
  const wasDeletedWithStudent = lesson && !!lesson.deletedWithStudentId
  const restored = restoreRecord(data, "lessons", id)
  if (restored && wasDeleted && !wasDeletedWithStudent) adjustConfirmedLessonHours(data, lesson, -1)
  if (restored && Array.isArray(data.income)) {
    data.income.forEach(function (item) {
      if (item.deletedWithLessonId === id || (lesson && item.deletedWithStudentId === lesson.studentId)) {
        item.isDeleted = false
        item.deletedAt = null
        item.deletedWithStudentId = null
        item.deletedWithLessonId = null
      }
    })
  }
  return restored
}
function listArchivedStudents(data) {
  const students = Array.isArray(data) ? data : (data && Array.isArray(data.students) ? data.students : [])
  return students.filter(function (student) { return !isDeleted(student) && (student.archived === true || student.status === "archived") })
}
function listTrials(data) {
  const trials = Array.isArray(data) ? data : (data && Array.isArray(data.trials) ? data.trials : [])
  return trials.filter(function (trial) { return !isDeleted(trial) })
}
function visibleStudents(data, options) {
  const students = Array.isArray(data) ? data : (data && Array.isArray(data.students) ? data.students : [])
  const includeArchived = options === true || (options && options.includeArchived === true)
  return students.filter(function (student) {
    return !isDeleted(student) && (includeArchived || (student.archived !== true && student.status !== "archived"))
  })
}
function renderTemplate(template, context) {
  const content = typeof template === "string" ? template : (template && template.content) || ""
  const values = context || {}
  const names = { "学生名": ["学生名", "studentName", "name"], "日期": ["日期", "date"], "时间": ["时间", "time"], "金额": ["金额", "amount"] }
  return content.replace(/\{\{(学生名|日期|时间|金额)\}\}|\{(学生名|日期|时间|金额)\}/g, function (placeholder, doubleKey, singleKey) {
    const key = doubleKey || singleKey
    const keys = names[key]
    for (let i = 0; i < keys.length; i++) {
      if (values[keys[i]] !== undefined && values[keys[i]] !== null && values[keys[i]] !== "") return String(values[keys[i]])
    }
    return placeholder
  })
}
function monthCalendar(data, month) {
  const parts = String(month || "").split("-")
  const year = Number(parts[0]); const monthNumber = Number(parts[1])
  const count = year && monthNumber >= 1 && monthNumber <= 12 ? new Date(year, monthNumber, 0).getDate() : 0
  const schedule = data && Array.isArray(data.schedule) ? data.schedule : []
  const lessons = schedule.filter(function (item) { return !isDeleted(item) && item.date && item.date.slice(0, 7) === month })
  const days = []
  for (let day = 1; day <= count; day++) {
    const date = month + "-" + String(day).padStart(2, "0")
    const items = lessons.filter(function (item) { return item.date === date }).sort(function (a, b) { return String(a.start || "").localeCompare(String(b.start || "")) })
    days.push({ date: date, hasLesson: items.length > 0, lessons: items })
  }
  return { month: month, days: days, lessons: lessons }
}
function inRange(date, startDate, endDate) {
  return !!date && (!startDate || date >= startDate) && (!endDate || date <= endDate)
}
function reportCardStats(data, studentId, startDate, endDate) {
  data = data || {}
  const lessons = (Array.isArray(data.lessons) ? data.lessons : []).filter(function (item) {
    return !isDeleted(item) && item.studentId === studentId && item.confirmed && inRange(item.date, startDate, endDate)
  })
  const leaves = (Array.isArray(data.leaves) ? data.leaves : []).filter(function (item) {
    return !isDeleted(item) && item.studentId === studentId && inRange(item.date, startDate, endDate)
  })
  const marked = lessons.filter(function (item) { return item.homeworkDone === "done" || item.homeworkDone === "todo" })
  const done = marked.filter(function (item) { return item.homeworkDone === "done" }).length
  const scores = (Array.isArray(data.scores) ? data.scores : []).filter(function (item) {
    return !isDeleted(item) && item.studentId === studentId && inRange(item.date, startDate, endDate)
  }).sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || "")) })
  return {
    totalLessons: lessons.length,
    attendanceRate: lessons.length + leaves.length === 0 ? null : Math.round(lessons.length / (lessons.length + leaves.length) * 100),
    homeworkCompletionRate: marked.length === 0 ? null : Math.round(done / marked.length * 100),
    progressHighlights: scores.length ? scores : "暂无记录"
  }
}
module.exports = {
  DATA_VERSION: DATA_VERSION,
  getData: getData, saveData: saveData, updateData: updateData, makeId: makeId, formatMoney: formatMoney, localDate: localDate, addDays: addDays, weekdayOf: weekdayOf, shiftMonthKey: shiftMonthKey, formatBeijingTime: formatBeijingTime, beijingParts: beijingParts,
  SETTINGS_KEY: SETTINGS_KEY, TEMPLATES_KEY: TEMPLATES_KEY, TEMPLATE_CATEGORIES: TEMPLATE_CATEGORIES, GRADE_OPTIONS: GRADE_OPTIONS,
  emptySettings: emptySettings, normalizeSettings: normalizeSettings, getSettings: getSettings, saveSettings: saveSettings,
  getTemplates: getTemplates, saveTemplates: saveTemplates, addTemplate: addTemplate, updateTemplate: updateTemplate, deleteTemplate: deleteTemplate, shouldRequestSubscribe: shouldRequestSubscribe,
  emptyData: emptyData, ensureData: ensureData, migrateData: migrateData, migrateIfNeeded: migrateIfNeeded,
  weeklyFrequency: weeklyFrequency, predictRunOut: predictRunOut, formatForecastText: formatForecastText, leaveStats: leaveStats, homeworkRate: homeworkRate,
  hasConflict: hasConflict, generateWeekly: generateWeekly, deleteBatch: deleteBatch, markLeave: markLeave,
  lessonStudentIds: lessonStudentIds, lessonStudentNames: lessonStudentNames, lessonGroupLabel: lessonGroupLabel, lessonTotalPrice: lessonTotalPrice, findNextLesson: findNextLesson, confirmLesson: confirmLesson, lastLessonDate: lastLessonDate,
  tomorrowLessons: tomorrowLessons, buildTomorrowMessage: buildTomorrowMessage,
  monthlyStatement: monthlyStatement, dashboardStats: dashboardStats,
  exportData: exportData, importData: importData, convertTrial: convertTrial,
  listUnpaidIncome: listUnpaidIncome, buildUrgeMessage: buildUrgeMessage,
  applyLeaveHandling: applyLeaveHandling, checkMakeupConflict: checkMakeupConflict,
  netIncome: netIncome, isRefundedLesson: isRefundedLesson,
  listMakeupTodos: listMakeupTodos, markMakeupCompleted: markMakeupCompleted,
  listRecycleBin: listRecycleBin, softDelete: softDelete, restoreRecord: restoreRecord,
  softDeleteLesson: softDeleteLesson, restoreLessonRecord: restoreLessonRecord,
  listArchivedStudents: listArchivedStudents, visibleStudents: visibleStudents, listTrials: listTrials,
  renderTemplate: renderTemplate, monthCalendar: monthCalendar,
  reportCardStats: reportCardStats
}

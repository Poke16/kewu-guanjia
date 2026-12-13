const store = require("./store")
const STORAGE_KEY = "kewu-guanjia-calendar-sync-v1"

function getWeekStart(dateText) {
  const day = store.weekdayOf(dateText)
  return store.addDays(dateText, -(day === 0 ? 6 : day - 1))
}

function getWeekSchedule(schedule, dateText) {
  const start = getWeekStart(dateText)
  const end = store.addDays(start, 6)
  return (Array.isArray(schedule) ? schedule : [])
    .filter(function (item) {
      return item && item.id != null && item.date >= start && item.date <= end &&
        item.isDeleted !== true && item.deletedAt == null &&
        item.status !== "cancelled" && item.status !== "leave"
    })
    .slice()
    .sort(function (a, b) {
      return a.date === b.date ? String(a.start || "").localeCompare(String(b.start || "")) : a.date.localeCompare(b.date)
    })
}

function getSyncedIds(weekStart, storage) {
  storage = storage || wx
  const saved = storage.getStorageSync(STORAGE_KEY)
  if (!saved || saved.weekStart !== weekStart || !Array.isArray(saved.ids)) return []
  return saved.ids
}

function getEventFingerprint(item) {
  return JSON.stringify([String(item.id), item.date || "", item.start || "", item.end || ""])
}

function isEventSynced(syncedIds, item) {
  return Array.isArray(syncedIds) && !!item &&
    (syncedIds.indexOf(getEventFingerprint(item)) >= 0 || syncedIds.indexOf(String(item.id)) >= 0)
}

function markEventSynced(weekStart, scheduleItem, storage) {
  storage = storage || wx
  const ids = getSyncedIds(weekStart, storage)
  const id = getEventFingerprint(scheduleItem)
  if (ids.indexOf(id) < 0) ids.push(id)
  storage.setStorageSync(STORAGE_KEY, { weekStart: weekStart, ids: ids })
  return ids
}

function toPhoneCalendarEvent(item) {
  const dateParts = String(item.date || "").split("-").map(Number)
  const startParts = String(item.start || "").split(":").map(Number)
  const endParts = String(item.end || "").split(":").map(Number)
  const names = store.lessonStudentNames(item).join("、")
  const topic = item.topic || "课程"
  const subject = store.getSettings().subject
  return {
    title: names ? (subject ? subject + "课：" : "上课：") + names : "课程",
    startTime: Math.floor(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2], startParts[0] - 8, startParts[1]) / 1000),
    endTime: Math.floor(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2], endParts[0] - 8, endParts[1]) / 1000),
    description: topic,
    alarm: true
  }
}

module.exports = {
  getWeekStart: getWeekStart,
  getWeekSchedule: getWeekSchedule,
  getEventFingerprint: getEventFingerprint,
  isEventSynced: isEventSynced,
  getSyncedIds: getSyncedIds,
  markEventSynced: markEventSynced,
  toPhoneCalendarEvent: toPhoneCalendarEvent
}

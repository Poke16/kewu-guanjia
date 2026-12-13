const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000

function beijingParts(timestamp) {
  const shifted = new Date((timestamp === undefined ? Date.now() : timestamp) + BEIJING_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes()
  }
}

function dateOffset(days, timestamp) {
  const parts = beijingParts((timestamp === undefined ? Date.now() : timestamp) + (days || 0) * 24 * 60 * 60 * 1000)
  return parts.year + "-" + String(parts.month).padStart(2, "0") + "-" + String(parts.day).padStart(2, "0")
}

function getReminderTarget(timestamp) {
  const parts = beijingParts((timestamp === undefined ? Date.now() : timestamp) + 30 * 60 * 1000)
  return {
    date: parts.year + "-" + String(parts.month).padStart(2, "0") + "-" + String(parts.day).padStart(2, "0"),
    time: String(parts.hour).padStart(2, "0") + ":" + String(parts.minute).padStart(2, "0")
  }
}

function dueSchedule(schedule, timestamp) {
  const target = getReminderTarget(timestamp)
  return (Array.isArray(schedule) ? schedule : []).filter(function (item) {
    return item && item.id != null && item.date === target.date && item.start === target.time &&
      item.isDeleted !== true && item.deletedAt == null &&
      (!item.status || item.status === "planned")
  })
}

function shouldSendClassReminder(subscriber) {
  return Boolean(subscriber && subscriber.openid && subscriber.classReminderEnabled === true && subscriber.classReminderTemplateId)
}

function deliveryKey(scheduleId, date, openid) {
  return [scheduleId, date, openid].map(function (value) {
    return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "_")
  }).join("-")
}

function isDailyReminderMinute(timestamp) {
  const parts = beijingParts(timestamp)
  return parts.hour === 18 && parts.minute === 0
}

function isTimerTrigger(event) {
  return !!event && event.Type === "Timer" && event.TriggerName === "send-reminders-daily"
}

// 订阅消息模板 ID 只允许微信下发的模板 ID 字符：字母、数字、下划线与连字符，
// 长度不超过 128。非法或空值返回空字符串，调用方不得用它覆盖已有配置。
function sanitizeTemplateId(value) {
  if (typeof value !== "string") return ""
  const trimmed = value.trim()
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(trimmed)) return ""
  return trimmed
}

// 合并订阅配置：只用新值中合法且非空的字段覆盖旧值，空值或非法值保留旧值，
// 防止一次空提交把全局模板配置清空。
function mergeSubscriptionSettings(existing, incoming) {
  const current = existing || {}
  const next = incoming || {}
  const merged = {}
  const fields = ["tomorrowTemplateId", "renewalTemplateId", "classReminderTemplateId"]
  for (const field of fields) {
    const value = sanitizeTemplateId(next[field])
    merged[field] = value || sanitizeTemplateId(current[field])
  }
  return merged
}

module.exports = {
  beijingParts: beijingParts,
  dateOffset: dateOffset,
  getReminderTarget: getReminderTarget,
  dueSchedule: dueSchedule,
  shouldSendClassReminder: shouldSendClassReminder,
  deliveryKey: deliveryKey,
  isDailyReminderMinute: isDailyReminderMinute,
  isTimerTrigger: isTimerTrigger,
  sanitizeTemplateId: sanitizeTemplateId,
  mergeSubscriptionSettings: mergeSubscriptionSettings
}

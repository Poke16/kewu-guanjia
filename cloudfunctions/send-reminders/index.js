const cloud = require("wx-server-sdk")
const reminderUtils = require("./reminder-utils")

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

function dateOffset(days) {
  return reminderUtils.dateOffset(days)
}

async function registerSubscriber(db, wxContext, event) {
  if (!wxContext.OPENID) return { ok: false, reason: "no-openid" }
  const incoming = {
    tomorrowTemplateId: reminderUtils.sanitizeTemplateId(event.tomorrowTemplateId),
    renewalTemplateId: reminderUtils.sanitizeTemplateId(event.renewalTemplateId),
    classReminderTemplateId: reminderUtils.sanitizeTemplateId(event.classReminderTemplateId)
  }
  await db.collection("subscribers").doc(wxContext.OPENID).set({
    data: {
      openid: wxContext.OPENID,
      tomorrowTemplateId: incoming.tomorrowTemplateId,
      renewalTemplateId: incoming.renewalTemplateId,
      classReminderTemplateId: incoming.classReminderTemplateId,
      classReminderEnabled: event.classReminderEnabled === true,
      updatedAt: new Date()
    }
  })
  // 全局订阅配置只接受合法且非空的新值，空值或非法值保留旧值：
  // 任何调用者都不得用一次空提交清空全员的模板配置。
  let existing = {}
  let settingsRead = true
  try {
    const settings = await db.collection("settings").doc("subscription").get()
    existing = settings.data || {}
  } catch (err) {
    settingsRead = false
    console.error("Failed to read subscription settings", err)
  }
  if (settingsRead) {
    const merged = reminderUtils.mergeSubscriptionSettings(existing, incoming)
    await db.collection("settings").doc("subscription").set({
      data: {
        tomorrowTemplateId: merged.tomorrowTemplateId,
        renewalTemplateId: merged.renewalTemplateId,
        classReminderTemplateId: merged.classReminderTemplateId,
        updatedAt: new Date()
      }
    })
  }
  return { ok: true, openid: wxContext.OPENID, settingsSaved: settingsRead }
}

async function sendToSubscribers(db, templateId, dataFor, page) {
  if (!templateId) return { sent: 0, skipped: "no-template" }
  const subscribers = await db.collection("subscribers").limit(1000).get()
  let sent = 0
  for (const subscriber of subscribers.data || []) {
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: subscriber.openid,
        templateId: templateId,
        page: page || "pages/home/index",
        data: dataFor(subscriber),
        miniprogramState: "formal"
      })
      sent++
    } catch (err) {
      console.error("Failed to send reminder", err)
    }
  }
  return { sent: sent }
}

async function sendClassReminders(db, ids, now) {
  if (!ids.classReminderTemplateId) return { sent: 0, skipped: "no-template" }
  let schedules
  let subscribers
  try {
    const target = reminderUtils.getReminderTarget(now)
    const result = await db.collection("schedule").where({ date: target.date }).limit(1000).get()
    schedules = reminderUtils.dueSchedule(result.data, now)
    if (!schedules.length) return { sent: 0, skipped: "no-due-course" }
    const subscriberResult = await db.collection("subscribers").limit(1000).get()
    subscribers = subscriberResult.data || []
  } catch (err) {
    console.error("Failed to load class reminder data", err)
    return { sent: 0, skipped: "database-read-failed" }
  }

  let sent = 0
  const deliveries = db.collection("class-reminder-deliveries")
  for (const subscriber of subscribers) {
    if (!reminderUtils.shouldSendClassReminder(subscriber)) continue
    for (const schedule of schedules) {
      const key = reminderUtils.deliveryKey(schedule.id, schedule.date, subscriber.openid)
      try {
        const existing = await deliveries.where({ id: key }).limit(1).get()
        if (existing && existing.data && existing.data.length) continue
      } catch (err) {
        console.error("Failed to check class reminder delivery", key, err)
        continue
      }
      try {
        const studentName = schedule.studentName ||
          (Array.isArray(schedule.studentNames) ? schedule.studentNames[0] : "") ||
          "有课程安排"
        await cloud.openapi.subscribeMessage.send({
          touser: subscriber.openid,
          templateId: subscriber.classReminderTemplateId,
          page: "pages/home/index",
          data: {
            thing1: { value: studentName },
            date2: { value: schedule.date },
            time3: { value: schedule.start }
          },
          miniprogramState: "formal"
        })
        await deliveries.doc(key).set({
          data: { id: key, scheduleId: schedule.id, date: schedule.date, openid: subscriber.openid, sentAt: new Date() }
        })
        sent++
      } catch (err) {
        console.error("Failed to send class reminder", key, err)
      }
    }
  }
  return { sent: sent }
}

exports.main = async function (event, context) {
  const wxContext = cloud.getWXContext() || {}
  if (event && event.action === "register") {
    return registerSubscriber(cloud.database(), wxContext, event)
  }
  if (event && event.action) {
    return { ok: false, reason: "unknown-action" }
  }
  if (wxContext.SOURCE !== "wx_trigger" || !reminderUtils.isTimerTrigger(event)) {
    return { ok: false, reason: "unknown-source" }
  }

  const db = cloud.database()
  let settings = { data: {} }
  try {
    settings = await db.collection("settings").doc("subscription").get()
  } catch (err) {
    console.error("Failed to read subscription settings", err)
  }
  const ids = settings.data || {}
  const now = Date.now()
  const classReminderResult = await sendClassReminders(db, ids, now)
  if (!reminderUtils.isDailyReminderMinute(now)) {
    return { ok: true, classReminderResult: classReminderResult }
  }
  const tomorrow = dateOffset(1)
  const today = dateOffset(0)
  let tomorrowCount = 0
  let tomorrowSchedule = []
  try {
    const result = await db.collection("schedule").where({ date: tomorrow }).limit(1000).get()
    tomorrowSchedule = (result.data || []).filter(function (item) {
      return item && item.isDeleted !== true && item.deletedAt == null &&
        item.status !== "cancelled" && item.status !== "leave" && item.status !== "completed"
    })
    tomorrowCount = tomorrowSchedule.length
  } catch (err) {
    console.error("Failed to load tomorrow schedule", err)
  }

  const courseResult = tomorrowSchedule.length
    ? await sendToSubscribers(db, ids.tomorrowTemplateId, function () {
      const first = tomorrowSchedule[0] || {}
      return {
        thing1: { value: first.studentName || "有课程安排" },
        date2: { value: tomorrow },
        time3: { value: first.start || "" }
      }
    }, "pages/home/index")
    : { sent: 0, skipped: "no-schedule" }

  let renewals = []
  try {
    const result = await db.collection("students").limit(1000).get()
    renewals = (result.data || []).filter(function (student) {
      return student.status === "active" && student.isDeleted !== true && student.deletedAt == null &&
        Number(student.remaining || 0) <= 3
    })
  } catch (err) {
    console.error("Failed to load students", err)
  }

  const renewalResult = renewals.length
    ? await sendToSubscribers(db, ids.renewalTemplateId, function () {
    const first = renewals[0] || {}
    return {
      thing1: { value: first.name || "续费提醒" },
      number2: { value: String(first.remaining || 0) },
      date3: { value: today }
    }
  }, "pages/mine/index")
    : { sent: 0, skipped: "no-renewals" }

  return {
    ok: true,
    tomorrow,
    tomorrowCount,
    renewalCount: renewals.length,
    courseResult,
    renewalResult,
    classReminderResult
  }
}

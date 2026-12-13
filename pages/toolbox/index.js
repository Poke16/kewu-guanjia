const store = require("../../utils/store")
const calendarSync = require("../../utils/calendar-sync")
const showToast = require("../../utils/toast")

Page({
  data: {
    calendarSynced: false,
    reminderEnabled: false,
    reminderConfigured: false
  },
  onShow() {
    this.refreshState()
  },
  refreshState() {
    const today = store.localDate()
    const weekStart = calendarSync.getWeekStart(today)
    const schedules = calendarSync.getWeekSchedule(store.getData().schedule, today)
    const syncedIds = calendarSync.getSyncedIds(weekStart, wx)
    const settings = store.getSettings()
    const cloudAvailable = require("../../utils/cloud").getCloudStatus().available
    const reminderConfigured = Boolean(settings.classReminderTemplateId && cloudAvailable)
    this.setData({
      calendarSynced: schedules.length > 0 && schedules.every(function (item) {
        return calendarSync.isEventSynced(syncedIds, item)
      }),
      reminderConfigured: reminderConfigured,
      reminderEnabled: reminderConfigured && settings.classReminderEnabled
    })
  },
  syncCalendar() {
    const today = store.localDate()
    const weekStart = calendarSync.getWeekStart(today)
    const schedules = calendarSync.getWeekSchedule(store.getData().schedule, today)
    if (!schedules.length) {
      showToast({ title: "本周没有课程安排", icon: "none" })
      return
    }
    if (this.data.calendarSynced) return
    if (typeof wx.addPhoneCalendar !== "function" || typeof wx.authorize !== "function") {
      showToast({ title: "当前微信版本暂不支持日历同步", icon: "none" })
      return
    }
    const syncedIds = calendarSync.getSyncedIds(weekStart, wx)
    const pending = schedules.filter(function (item) {
      return !calendarSync.isEventSynced(syncedIds, item)
    })
    if (!pending.length) {
      this.refreshState()
      return
    }
    wx.authorize({
      scope: "scope.addPhoneCalendar",
      success: () => this.addCalendarEvents(pending, weekStart, 0),
      fail: () => showToast({ title: "未获得日历权限，请在微信设置中开启", icon: "none" })
    })
  },
  addCalendarEvents(schedules, weekStart, index) {
    if (index >= schedules.length) {
      this.refreshState()
      showToast({ title: "本周课表已同步到日历", icon: "success" })
      return
    }
    const item = schedules[index]
    wx.addPhoneCalendar(Object.assign(calendarSync.toPhoneCalendarEvent(item), {
      success: () => {
        try {
          calendarSync.markEventSynced(weekStart, item, wx)
        } catch (err) {
          showToast({ title: "日历已添加，但同步状态保存失败", icon: "none" })
          this.refreshState()
          return
        }
        this.addCalendarEvents(schedules, weekStart, index + 1)
      },
      fail: () => {
        this.refreshState()
        showToast({ title: "日历添加失败，请检查权限后重试", icon: "none" })
      }
    }))
  },
  changeReminder(event) {
    const enabled = Boolean(event.detail && event.detail.value)
    const settings = store.getSettings()
    const cloud = require("../../utils/cloud")
    if (!enabled) {
      const saved = store.saveSettings(Object.assign({}, settings, { classReminderEnabled: false }))
      this.setData({ reminderEnabled: false })
      cloud.registerSubscribe()
      return saved
    }
    if (!settings.classReminderTemplateId) {
      this.setData({ reminderEnabled: false })
      showToast({ title: "请先在备份与设置填写课前提醒模板 ID", icon: "none" })
      return
    }
    if (!cloud.getCloudStatus().available) {
      this.setData({ reminderEnabled: false })
      showToast({ title: "请先在备份与设置配置云环境 ID", icon: "none" })
      return
    }
    if (typeof wx.requestSubscribeMessage !== "function") {
      this.setData({ reminderEnabled: false })
      showToast({ title: "当前微信版本暂不支持订阅消息", icon: "none" })
      return
    }
    wx.requestSubscribeMessage({
      tmplIds: [settings.classReminderTemplateId],
      success: (result) => {
        if (!result || result[settings.classReminderTemplateId] !== "accept") {
          this.setData({ reminderEnabled: false })
          showToast({ title: "未授权订阅，课前提醒未开启", icon: "none" })
          return
        }
        const saved = store.saveSettings(Object.assign({}, settings, { classReminderEnabled: true }))
        cloud.registerSubscribe().then((result) => {
          if (!result.ok) {
            store.saveSettings(Object.assign({}, saved, { classReminderEnabled: false }))
            this.setData({ reminderEnabled: false })
            showToast({ title: "订阅登记失败，请检查云开发设置", icon: "none" })
            return
          }
          this.setData({ reminderEnabled: true })
          showToast({ title: "课前提醒已开启", icon: "success" })
        })
      },
      fail: () => {
        this.setData({ reminderEnabled: false })
        showToast({ title: "订阅授权未完成，课前提醒未开启", icon: "none" })
      }
    })
  },
  openTemplates() { wx.navigateTo({ url: "/pages/templates/index" }) },
  openRecycleBin() { wx.navigateTo({ url: "/pages/recycle-bin/index" }) }
})

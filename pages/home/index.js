const store = require('../../utils/store')

Page({
  data: { dateLabel: '', subject: '', teacherName: '老师', todayCount: 0, nextLesson: null, activeCount: 0, renewals: [], schedules: [], recentLessons: [], tomorrow: [], tomorrowDate: "", expiring: [], makeupNearCount: 0, makeupNextCount: 0 },
  onShow() {
    this.requestSubscribeIfNeeded()
    const data = store.getData()
    const settings = store.getSettings()
    const today = store.localDate()
    const renewals = data.students.filter((student) => student.status === 'active' && student.remaining <= 3)
    const tomorrowDate = store.localDate(1)
    const tomorrow = store.tomorrowLessons(data, tomorrowDate)
    const expiring = data.students.filter((student) => student.status === 'active').map((student) => { const forecast = store.predictRunOut(student, data); return { id: student.id, name: student.name, grade: student.grade, initial: student.name.charAt(0), forecast: forecast, forecastText: store.formatForecastText(forecast) } }).filter((item) => item.forecast.level !== 'none').sort((a, b) => (a.forecast.daysLeft || 999) - (b.forecast.daysLeft || 999))
    const makeupTodos = store.listMakeupTodos(data)
    const todayLessons = data.schedule.filter((item) => item.date === today).sort((a, b) => a.start.localeCompare(b.start)).map((item) => ({
      ...item,
      displayNames: store.lessonStudentNames(item).join("、"),
      groupLabel: store.lessonGroupLabel(item),
      displayPrice: store.lessonTotalPrice(item)
    }))
    const nowTime = store.formatBeijingTime(Date.now()).slice(11, 16)
    const nextLesson = store.findNextLesson(todayLessons, nowTime)
    const tomorrowLessons = tomorrow.map((item) => ({
      ...item,
      displayNames: store.lessonStudentNames(item).join("、"),
      groupLabel: store.lessonGroupLabel(item),
      displayPrice: store.lessonTotalPrice(item)
    }))
    this.setData({
      subject: settings.subject,
      teacherName: settings.teacherName,
      dateLabel: today.replace(/-/g, '.'),
    todayCount: todayLessons.length,
    nextLesson: nextLesson,
      activeCount: data.students.filter((student) => student.status === 'active').length,
      renewals: renewals.map((student) => ({ ...student, initial: student.name.charAt(0) })),
    schedules: todayLessons,
      recentLessons: data.lessons.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
        .map((lesson) => ({ ...lesson, initial: lesson.studentName.charAt(0) })),
    tomorrow: tomorrowLessons,
      tomorrowDate: tomorrowDate,
      expiring: expiring,
      makeupNearCount: makeupTodos.near.length,
      makeupNextCount: makeupTodos.nextTerm.length
    })
  },
  requestSubscribeIfNeeded() {
    const settings = store.getSettings()
    if (!store.shouldRequestSubscribe(settings)) return
    if (typeof wx === "undefined" || typeof wx.requestSubscribeMessage !== "function") return
    const tmplIds = []
    if (settings.tomorrowTemplateId) tmplIds.push(settings.tomorrowTemplateId)
    if (settings.renewalTemplateId) tmplIds.push(settings.renewalTemplateId)
    const prompted = store.saveSettings(Object.assign({}, settings, { subscribePrompted: true }))
    wx.requestSubscribeMessage({
      tmplIds: tmplIds,
      success: function (result) {
        let accepted = false
        let rejected = false
        tmplIds.forEach(function (id) {
          if (result && result[id] === "accept") accepted = true
          if (result && (result[id] === "reject" || result[id] === "ban")) rejected = true
        })
        store.saveSettings(Object.assign({}, prompted, {
          subscribePrompted: true,
          subscribeRejected: rejected || !accepted
        }))
        if (accepted) {
          try { require('../../utils/cloud').registerSubscribe() } catch (err) {}
        }
      },
      fail: function () {
        store.saveSettings(Object.assign({}, prompted, { subscribePrompted: true, subscribeRejected: true }))
      }
    })
  },
  openRenewal(event) {
    wx.navigateTo({ url: `/pages/student-detail/index?id=${event.currentTarget.dataset.id}` })
  },
  goSchedule() { wx.switchTab({ url: '/pages/schedule/index' }) },
  goStudents() { wx.switchTab({ url: '/pages/students/index' }) },
  goRecords() { wx.navigateTo({ url: '/pages/records/index' }) },
  openDashboard() { wx.navigateTo({ url: "/pages/dashboard/index" }) },
  openMakeupTodos() { wx.navigateTo({ url: "/pages/makeup-todos/index" }) },
  copyTomorrowMessage() { wx.navigateTo({ url: `/pages/templates/index?category=${encodeURIComponent("确认上课")}&date=${this.data.tomorrowDate}` }) }
})

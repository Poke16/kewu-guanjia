Page({
  data: {
    studentCount: 0,
    lessonCount: 0,
    teacherName: '老师',
    profileSubtitle: '老师 · 用心陪伴每一步'
  },
  onShow() {
    const store = require('../../utils/store')
    const data = store.getData()
    const settings = store.getSettings()
    this.setData({
      studentCount: data.students.filter((item) => item.status === 'active').length,
      lessonCount: data.lessons.length,
      teacherName: settings.teacherName,
      profileSubtitle: (settings.subject ? settings.subject : '老师') + (settings.subject ? '老师' : '') + ' · 用心陪伴每一步'
    })
  },
  openRecords() { wx.navigateTo({ url: '/pages/records/index' }) },
  openToolbox() { wx.navigateTo({ url: '/pages/toolbox/index' }) },
  openMakeupTodos() { wx.navigateTo({ url: '/pages/makeup-todos/index' }) },
  openSettings() { wx.navigateTo({ url: '/pages/settings/index' }) },
})

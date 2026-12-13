const showToast = require('../../utils/toast')
const store = require('../../utils/store')

Page({
  data: { subject: '', near: [], nextTerm: [] },
  onShow() { this.refresh() },
  refresh() {
    const todos = store.listMakeupTodos(store.getData() || {})
    this.setData({
      subject: store.getSettings().subject,
      near: (Array.isArray(todos) ? todos : []).filter((item) => item.nextTermMakeup !== true && !!item.makeupDate),
      nextTerm: (Array.isArray(todos) ? todos : []).filter((item) => item.nextTermMakeup === true)
    })
  },
  goSchedule(event) {
    const id = event.currentTarget.dataset.id
    const leave = store.getData().leaves.find((item) => item.id === id)
    if (!leave) return
    const app = getApp()
    app.makeupTodo = { leaveId: id, date: leave.makeupDate || store.localDate(), studentId: leave.studentId }
    wx.switchTab({ url: '/pages/schedule/index' })
  },
  markCompleted(event) {
    const id = event.currentTarget.dataset.id
    store.updateData((data) => store.markMakeupCompleted(data, id))
    this.refresh()
    showToast({ title: '补课已完成，待办已消失', icon: 'success' })
  }
})

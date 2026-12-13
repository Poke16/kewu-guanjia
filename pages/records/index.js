const showToast = require('../../utils/toast')
const dialog = require('../../utils/dialog')
const store = require('../../utils/store')
const feedback = require('../../utils/feedback')

function inRange(date, filter, from, to) {
  const today = store.localDate()
  if (filter === 'today') return date === today
  if (filter === 'week') {
    const startText = store.addDays(today, -((store.weekdayOf(today) + 6) % 7))
    return date >= startText && date <= today
  }
  if (filter === 'month') return date.startsWith(today.slice(0, 7))
  if (filter === 'custom') return date >= from && date <= to
  return true
}

Page({
  data: { filter: 'month', subject: '', lessons: [], total: 0, from: store.localDate(-7), to: store.localDate(), showDates: false, editId: '', editAmount: '', editStatusIndex: 0, statuses: ['待结', '已结'], showEdit: false, showFeedback: false, showSentencePicker: false, sentenceGroups: [], sentenceGroupIndex: 0, feedbackText: '', feedbackImage: '', showLeave: false, leaveLessonId: '', leaveMethod: 'makeup', leaveReason: '', makeupDate: '', refundAmount: '', nextTermMakeup: false, dialogVisible: false },
  onShow() { this.refresh() },
  refresh() {
    const data = store.getData()
    const lessons = data.lessons.filter((item) => !item.isDeleted && item.deletedAt == null && inRange(item.date, this.data.filter, this.data.from, this.data.to))
      .sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start))
      .map((item) => ({ ...item, statusLabel: item.status === 'paid' ? '已结' : '待结', time: `${item.start} - ${item.end}` }))
    this.setData({ subject: store.getSettings().subject, lessons, total: lessons.reduce((sum, item) => sum + Number(item.amount), 0) })
  },
  chooseFilter(event) {
    const filter = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.filter
    this.setData({ filter, showDates: filter === 'custom' })
    this.refresh()
  },
  chooseFrom(event) { this.setData({ from: event.detail.value }); this.refresh() },
  chooseTo(event) { this.setData({ to: event.detail.value }); this.refresh() },
  closeRecordSwipe(id) {
    const cell = this.selectComponent(`#record-swipe-${id}`)
    if (cell) cell.close()
  },
  editLesson(event) {
    const lesson = store.getData().lessons.find((item) => item.id === event.currentTarget.dataset.id)
    if (!lesson) return
    this.closeRecordSwipe(lesson.id)
    this.setData({ editId: lesson.id, editAmount: `${lesson.amount}`, editStatusIndex: lesson.status === 'paid' ? 1 : 0, showEdit: true })
  },
  inputAmount(event) { this.setData({ editAmount: event.detail.value }) },
  chooseStatus(event) { this.setData({ editStatusIndex: Number(event.detail.value) }) },
  saveEdit() {
    const amount = Number(this.data.editAmount)
    if (!Number.isFinite(amount) || amount < 0) return showToast({ title: '请输入有效金额', icon: 'none' })
    store.updateData((data) => {
      const lesson = data.lessons.find((item) => item.id === this.data.editId)
      lesson.amount = amount
      lesson.status = this.data.editStatusIndex === 1 ? 'paid' : 'pending'
      const income = data.income.find((item) => !item.isDeleted && item.deletedAt == null && (item.lessonId === lesson.id || item.id === `i-${lesson.id}`))
      if (income) income.amount = amount
    })
    this.setData({ showEdit: false })
    this.refresh()
  },
  closeEdit() { this.setData({ showEdit: false }) },
  deleteLesson(event) {
    const id = event.currentTarget.dataset.id
    this.closeRecordSwipe(id)
    dialog.open(this, {
      title: '移入回收站',
      content: '课程记录及关联收入可在回收站恢复，确定移入吗？'
    }, () => {
      store.updateData((data) => {
        const lesson = data.lessons.find((item) => item.id === id)
        store.softDeleteLesson(data, id)
        if (lesson) {
          data.income.filter((item) => item.lessonId === lesson.id || item.id === `i-${lesson.id}`)
            .forEach((item) => store.softDelete(data, 'income', item.id))
        }
      })
      this.refresh()
      showToast({ title: '已移入回收站', icon: 'success' })
    })
  },
  openFeedback(event) {
    const lesson = store.getData().lessons.find((item) => item.id === event.currentTarget.dataset.id)
    if (!lesson) return
    this.setData({ feedbackText: feedback.buildLessonFeedback(lesson), showFeedback: true, activeFeedbackId: lesson.id })
  },
  inputFeedback(event) { this.setData({ feedbackText: event.detail.value }) },
  openSentencePicker() {
    const lesson = store.getData().lessons.find((item) => item.id === this.data.activeFeedbackId)
    const studentName = lesson ? lesson.studentName || "" : ""
    const order = ["表现好", "一般", "需努力", "作业", "课程内容", "鼓励表扬", "需要家长配合"]
    const groups = []
    const byGroup = {}
    store.getTemplates().filter(function (item) { return item.category === "课后反馈" }).forEach(function (item) {
      const group = item.group || "其他"
      if (!byGroup[group]) { byGroup[group] = { group: group, items: [] }; groups.push(byGroup[group]) }
      byGroup[group].items.push({ id: item.id, group: group, text: store.renderTemplate(item, { studentName: studentName }) })
    })
    groups.sort(function (a, b) {
      const ai = order.indexOf(a.group)
      const bi = order.indexOf(b.group)
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi)
    })
    this.setData({ sentenceGroups: groups, sentenceGroupIndex: 0, showSentencePicker: true })
  },
  chooseSentenceGroup(event) {
    this.setData({ sentenceGroupIndex: Number(event.currentTarget.dataset.index) })
  },
  chooseSentence(event) {
    const id = event.currentTarget.dataset.id
    let picked = null
    this.data.sentenceGroups.forEach(function (group) {
      group.items.forEach(function (item) { if (item.id === id) picked = item })
    })
    if (!picked) return
    const feedbackText = feedback.applyFeedbackSentence(this.data.feedbackText, picked.group, picked.text)
    this.setData({ feedbackText: feedbackText })
    showToast({ title: "已填入", icon: "success" })
  },
  closeSentencePicker() { this.setData({ showSentencePicker: false }) },
  saveFeedback() {
    const lesson = store.getData().lessons.find((item) => item.id === this.data.activeFeedbackId)
    store.updateData((data) => data.feedbacks.unshift({ id: store.makeId('f'), studentId: lesson ? lesson.studentId : '', text: this.data.feedbackText, date: store.localDate() }))
    const text = this.data.feedbackText
    this.setData({ showFeedback: false })
    wx.setClipboardData({ data: text, success: () => showToast({ title: '反馈已保存并复制', icon: 'success' }) })
  },
  closeFeedback() { this.setData({ showFeedback: false }) },
  markLessonLeave(event) {
    const id = event.currentTarget.dataset.id
    const lesson = store.getData().lessons.find(function (item) { return item.id === id })
    this.setData({
      showLeave: true, leaveLessonId: id, leaveMethod: 'makeup', leaveReason: '',
      makeupDate: lesson ? store.addDays(lesson.date, 7) : store.localDate(7), refundAmount: '', nextTermMakeup: false
    })
  },
  closeLeave() { this.setData({ showLeave: false }) },
  chooseLeaveMethod(event) {
    const leaveMethod = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.method
    this.setData({ leaveMethod })
  },
  inputLeaveReason(event) { this.setData({ leaveReason: event.detail.value }) },
  chooseMakeupDate(event) { this.setData({ makeupDate: event.detail.value, nextTermMakeup: false }) },
  chooseOneWeek() {
    const lesson = store.getData().lessons.find((item) => item.id === this.data.leaveLessonId)
    this.setData({ makeupDate: lesson ? store.addDays(lesson.date, 7) : store.localDate(7), nextTermMakeup: false })
  },
  chooseNextTerm(event) { this.setData({ nextTermMakeup: event.detail.value, makeupDate: event.detail.value ? '' : this.data.makeupDate }) },
  inputRefundAmount(event) { this.setData({ refundAmount: event.detail.value }) },
  submitLeave() {
    const that = this
    let result = null
    store.updateData(function (data) {
      const lesson = data.lessons.find(function (item) { return item.id === that.data.leaveLessonId })
      result = store.applyLeaveHandling(data, that.data.leaveLessonId, that.data.leaveMethod, {
        reason: that.data.leaveReason,
        makeupDate: that.data.makeupDate,
        nextTermMakeup: that.data.nextTermMakeup,
        refundAmount: Number(that.data.refundAmount),
        studentName: lesson ? lesson.studentName : ''
      })
    })
    if (!result || !result.ok) return dialog.open(that, { title: '请假处理未完成', content: (result && result.message) || '请稍后再试', showCancel: false })
    that.setData({ showLeave: false })
    that.refresh()
    showToast({ title: '请假处理已保存', icon: 'success' })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) },
  noop() {},
  markHomework(event) {
    const id = event.currentTarget.dataset.id
    const status = event.currentTarget.dataset.status
    store.updateData(function (data) { const lesson = data.lessons.find(function (item) { return item.id === id }); if (lesson) lesson.homeworkDone = status })
    this.refresh()
    showToast({ title: status === "done" ? "已标记作业完成" : status === "todo" ? "已标记作业未完成" : "已标记未布置作业", icon: "none" })
  },
  generateFeedbackImage() {
    const lesson = store.getData().lessons.find((item) => item.id === this.data.activeFeedbackId)
    if (!lesson) return showToast({ title: "请先选择一节课", icon: "none" })
    const that = this
    wx.showLoading({ title: "正在生成图片" })
    feedback.generateFeedbackImage(this, lesson, function (err, tempFilePath) { wx.hideLoading(); if (err) { showToast({ title: "生成图片失败", icon: "none" }) } else { that.setData({ feedbackImage: tempFilePath }); showToast({ title: "图片已生成", icon: "success" }) } })
  },
shareFeedbackImage() {
  if (!this.data.feedbackImage) return
  feedback.shareFeedbackImage(this.data.feedbackImage, function (err) { if (err) { showToast({ title: "分享未完成，可先保存到相册", icon: "none" }) } else { showToast({ title: "已分享", icon: "success" }) } })
},
  saveFeedbackImage() {
    if (!this.data.feedbackImage) return
    feedback.saveFeedbackImage(this.data.feedbackImage, function (err) { if (err) { showToast({ title: "保存失败，请检查相册权限", icon: "none" }) } else { showToast({ title: "已保存到相册", icon: "success" }) } })
  }
})

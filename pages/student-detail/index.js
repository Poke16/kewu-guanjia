const showToast = require('../../utils/toast')
const dialog = require('../../utils/dialog')
const store = require('../../utils/store')
const feedback = require('../../utils/feedback')
const studentCards = require('../../utils/student-cards')

Page({
  data: { id: '', subject: '', signature: '老师', student: {}, lessons: [], courseCount: 0, feedbackCount: 0, showRecharge: false, showScoreForm: false, rechargeCount: '', paymentIndex: 0, payments: ['微信支付', '支付宝', '现金', '银行转账'], rechargeNote: '', rechargeAmount: 0, feedbackText: '', showFeedback: false, forecast: null, forecastText: '', leaveStats: null, homeworkRate: null, scores: [], scoreName: '', scoreValue: '', scoreMax: '100', scoreDate: '', reportStartDate: '', reportEndDate: '', reportCanvasHeight: 1000, reportImagePath: '', dialogVisible: false },
  onLoad(options) {
    const today = store.localDate()
    const year = Number(today.slice(0, 4))
    const month = Number(today.slice(5, 7))
    let reportStartDate
    let reportEndDate
    if (month === 1) {
      reportStartDate = (year - 1) + '-09-01'
      reportEndDate = year + '-01-31'
    } else if (month >= 9) {
      reportStartDate = year + '-09-01'
      reportEndDate = (year + 1) + '-01-31'
    } else {
      reportStartDate = year + '-02-01'
      reportEndDate = year + '-07-31'
    }
    this.setData({ id: options.id || '', reportStartDate: reportStartDate, reportEndDate: reportEndDate })
  },
  onShow() { this.refresh() },
  refresh() {
    const data = store.getData()
    const student = data.students.find((item) => item.id === this.data.id && !item.isDeleted && item.deletedAt == null)
    if (!student) return showToast({ title: '未找到该学生', icon: 'none' })
    const lessons = data.lessons.filter((item) => !item.isDeleted && item.deletedAt == null && item.studentId === student.id).sort((a, b) => b.date.localeCompare(a.date))
    const settings = store.getSettings()
    this.setData({
      subject: settings.subject,
      signature: settings.signature,
      student: { ...student, subject: student.subject || settings.subject, initial: student.name.charAt(0), progress: student.totalLessons ? Math.round(student.consumed / student.totalLessons * 100) : 0, remainingValue: student.remaining * student.price, consumedValue: student.consumed * student.price, totalValue: student.totalLessons * student.price },
      lessons: lessons,
      courseCount: lessons.length,
      feedbackCount: data.feedbacks.filter((item) => !item.isDeleted && item.deletedAt == null && item.studentId === student.id).length,
      forecast: store.predictRunOut(student, data),
      forecastText: store.formatForecastText(store.predictRunOut(student, data)),
      leaveStats: store.leaveStats(student.id, data),
      homeworkRate: store.homeworkRate(student.id, data),
      scores: (data.scores || []).filter((sc) => !sc.isDeleted && sc.deletedAt == null && sc.studentId === student.id).sort((a, b) => a.date.localeCompare(b.date))
    })
  },
  editStudent() { wx.navigateTo({ url: `/pages/student-edit/index?id=${this.data.id}` }) },
  openScoreForm() { this.setData({ showScoreForm: true }) },
  closeScoreForm() { this.setData({ showScoreForm: false }) },
  openRecharge() { this.setData({ showRecharge: true, rechargeCount: '', rechargeNote: '', paymentIndex: 0, rechargeAmount: 0 }) },
  closeRecharge() { this.setData({ showRecharge: false }) },
  inputRechargeCount(event) {
    const rechargeCount = event.detail.value
    this.setData({ rechargeCount, rechargeAmount: (parseInt(rechargeCount, 10) || 0) * this.data.student.price })
  },
  choosePayment(event) { this.setData({ paymentIndex: Number(event.detail.value) }) },
  inputRechargeNote(event) { this.setData({ rechargeNote: event.detail.value }) },
  saveRecharge() {
    const count = Number(this.data.rechargeCount)
    if (!Number.isInteger(count) || count < 1) return showToast({ title: '请输入有效的充值课时', icon: 'none' })
    store.updateData((data) => {
      const student = data.students.find((item) => item.id === this.data.id)
      if (!student) return showToast({ title: '未找到该学生', icon: 'none' })
      student.totalLessons += count
      student.remaining += count
      data.income.unshift({ id: store.makeId('i'), studentId: student.id, studentName: student.name, lessonCount: count, date: store.localDate(), amount: this.data.rechargeAmount, type: 'recharge', paymentStatus: 'paid', paidAt: new Date().toISOString(), note: `${student.name}充值${count}节课，${this.data.payments[this.data.paymentIndex]}${this.data.rechargeNote ? `，${this.data.rechargeNote}` : ''}` })
    })
    this.setData({ showRecharge: false })
    this.refresh()
    showToast({ title: '课时充值成功', icon: 'success' })
  },
  openFeedback(event) {
    const lesson = this.data.lessons.find((item) => item.id === event.currentTarget.dataset.id)
    if (!lesson) return
    this.setData({ feedbackText: feedback.buildLessonFeedback(lesson), showFeedback: true })
  },
  inputFeedback(event) { this.setData({ feedbackText: event.detail.value }) },
  saveFeedback() {
    store.updateData((data) => data.feedbacks.unshift({ id: store.makeId('f'), studentId: this.data.id, text: this.data.feedbackText, date: store.localDate() }))
    this.setData({ showFeedback: false })
    this.refresh()
    wx.setClipboardData({ data: this.data.feedbackText, success: () => showToast({ title: '反馈已保存并复制', icon: 'success' }) })
  },
  closeFeedback() { this.setData({ showFeedback: false }) },
  archiveStudent() {
    const isArchived = this.data.student.status === 'archived'
    dialog.open(this, {
      title: isArchived ? '恢复学生' : '归档学生',
      content: isArchived ? '确认将该学生恢复为在读状态？' : '归档后学生不会显示在在读列表中，是否继续？'
    }, () => {
      store.updateData((data) => {
        const student = data.students.find((item) => item.id === this.data.id)
        if (!student) return showToast({ title: '未找到该学生', icon: 'none' })
        student.status = isArchived ? 'active' : 'archived'
      })
      this.refresh()
    })
  },
  deleteStudent() {
    if (!this.data.student.id) return showToast({ title: '未找到该学生', icon: 'none' })
    dialog.open(this, {
      title: '移入回收站',
      content: '学生及其关联课次、收入和记录将一并移入回收站，可在回收站恢复。确定继续吗？'
    }, () => {
      store.updateData((data) => store.softDelete(data, 'students', this.data.id))
      showToast({ title: '已移入回收站', icon: 'success' })
      wx.navigateBack()
    })
  },
  inputScoreName(event) { this.setData({ scoreName: event.detail.value }) },
  inputScoreValue(event) { this.setData({ scoreValue: event.detail.value }) },
  inputScoreMax(event) { this.setData({ scoreMax: event.detail.value }) },
  chooseScoreDate(event) { this.setData({ scoreDate: event.detail.value }) },
  chooseReportStartDate(event) { this._shareImage = null; this.setData({ reportStartDate: event.detail.value, reportImagePath: '' }) },
  chooseReportEndDate(event) { this._shareImage = null; this.setData({ reportEndDate: event.detail.value, reportImagePath: '' }) },
  generateReportCard() {
    const startDate = this.data.reportStartDate
    const endDate = this.data.reportEndDate
    if (!startDate || !endDate || startDate > endDate) return showToast({ title: '请选择有效的学期起止日期', icon: 'none' })
    const data = store.getData()
    const student = data.students.find((item) => item.id === this.data.id && !item.isDeleted && item.deletedAt == null)
    if (!student) return showToast({ title: '未找到该学生', icon: 'none' })
    const report = { studentName: student.name, startDate: startDate, endDate: endDate, stats: store.reportCardStats(data, student.id, startDate, endDate) }
    try {
      const layoutContext = wx.createCanvasContext('reportCanvas', this)
      const layout = studentCards.layoutReportCard(layoutContext, report)
      studentCards.renderCanvasToTempFilePath(this, 'reportCanvas', 'reportCanvasHeight', layout.height, function (ctx) {
        studentCards.drawReportCard(ctx, layout, this.data.signature)
      }, (err, path) => {
        if (err) return showToast({ title: '报告卡生成失败，请重试', icon: 'none' })
        this._shareImage = { path: path, title: student.name + '的学期结课报告' }
        this.setData({ reportImagePath: path })
      })
    } catch (err) {
      showToast({ title: '报告卡生成失败，请重试', icon: 'none' })
    }
  },
  saveGeneratedImage(event) {
    const path = this.data.reportImagePath
    if (!path) return showToast({ title: '请先生成图片', icon: 'none' })
    wx.saveImageToPhotosAlbum({
      filePath: path,
      success: () => showToast({ title: '已保存到相册', icon: 'success' }),
      fail: () => showToast({ title: '保存失败，请检查相册权限后重试', icon: 'none' })
    })
  },
  shareGeneratedImage(event) {
    const path = this.data.reportImagePath
    if (!path) return showToast({ title: '请先生成图片', icon: 'none' })
    const title = this.data.student.name + '的学期结课报告'
    if (typeof wx.shareAppMessage !== 'function') return showToast({ title: '当前微信版本暂不支持图片分享', icon: 'none' })
    wx.shareAppMessage({
      title: title,
      imageUrl: path,
      fail: () => showToast({ title: '分享失败，请重试', icon: 'none' })
    })
  },
  onShareAppMessage() {
    const image = this._shareImage
    return image ? { title: image.title, imageUrl: image.path } : { title: '课务管家' }
  },
  addScore() {
    if (!this.data.student.id) return showToast({ title: '未找到该学生', icon: 'none' })
    const name = (this.data.scoreName || "").trim()
    const score = Number(this.data.scoreValue)
    const max = Number(this.data.scoreMax) || 100
    const date = this.data.scoreDate || store.localDate()
    if (!name) return showToast({ title: "请填写考试名称", icon: "none" })
    if (!Number.isFinite(score) || score < 0 || score > max) return showToast({ title: "请填写有效得分", icon: "none" })
    const studentId = this.data.id
    store.updateData(function (data) {
      if (!data.scores) data.scores = []
      data.scores.push({ id: store.makeId("sc"), studentId: studentId, name: name, score: score, max: max, date: date })
    })
    this.setData({ scoreName: "", scoreValue: "", scoreMax: "100", scoreDate: "", showScoreForm: false })
    this.refresh()
    showToast({ title: "成绩已记录", icon: "success" })
  },
  deleteScore(event) {
    const id = event.currentTarget.dataset.id
    dialog.open(this, {
      title: '删除成绩',
      content: '确认删除这条成绩记录吗？'
    }, () => {
      store.updateData((data) => {
        const item = (data.scores || []).find((sc) => sc.id === id)
        if (item) { item.isDeleted = true; item.deletedAt = Date.now() }
      })
      this.refresh()
      showToast({ title: '已删除', icon: 'success' })
    })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) },
  noop() {},
})

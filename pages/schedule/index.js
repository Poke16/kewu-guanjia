const showToast = require('../../utils/toast')
const store = require('../../utils/store')
const feedback = require("../../utils/feedback")
const studentDraft = require('../../utils/student-draft')
const timeValue = require('../../utils/time-value')

function getWeek(dateText) {
  const day = store.weekdayOf(dateText)
  const monday = store.addDays(dateText, -(day === 0 ? 6 : day - 1))
  const names = "日一二三四五六".split("")
  return Array.from({ length: 7 }, (_, index) => {
    const text = store.addDays(monday, index)
    const current = store.weekdayOf(text)
    return { date: text, day: names[current], number: Number(text.slice(8, 10)) }
  })
}


function formatMonth(dateText) {
  return `${dateText.slice(0, 4)}年${Number(dateText.slice(5, 7))}月`
}

Page({
  data: { selectedDate: '', subject: '', monthLabel: '', viewMonth: '', viewMode: 'list', week: [], calendarDays: [], monthWeekdays: ['一', '二', '三', '四', '五', '六', '日'], lessons: [], students: [], showForm: false, selectedStudentIds: [], lowWarning: "", studentSearch: "", gradeFilterIndex: 0, gradeFilterOptions: ["全部年级"].concat(store.GRADE_OPTIONS), filteredStudents: [], showFlow: false, flowStep: 1, flowLesson: null, flowRecords: [], flowHomework: {}, flowFeedbacks: {}, flowActiveFeedbackId: "", flowSentenceGroups: [], flowSentenceGroupIndex: 0, showFlowSentencePicker: false, formDate: "", start: '18:00', end: '19:00', topic: '', timeMode: ['hour', 'minute'], studentPanelVisible: false, draftSelectedStudentIds: [], repeatWeekly: false, repeatWeekdays: [1], repeatWeeks: 8, repeatUntil: '', weekdays: [{ label: "周一", value: 1 }, { label: "周二", value: 2 }, { label: "周三", value: 3 }, { label: "周四", value: 4 }, { label: "周五", value: 5 }, { label: "周六", value: 6 }, { label: "周日", value: 0 }], showLeave: false, leaveScheduleId: '', leaveMethod: 'makeup', leaveReason: '', makeupDate: '', refundAmount: '', nextTermMakeup: false, leaveStudentId: null, leaveStudents: [] },
  onShow() {
    const app = getApp()
    const makeupTodo = app.makeupTodo
    const date = (makeupTodo && makeupTodo.date) || this.data.selectedDate || store.localDate()
    const data = store.getData()
    const viewMonth = date.slice(0, 7)
    const students = store.visibleStudents(data)
  students.sort(function (a, b) {
    const da = store.lastLessonDate(data, a.id)
    const db = store.lastLessonDate(data, b.id)
    if (da === db) return 0
    if (!da) return 1
    if (!db) return -1
    return db.localeCompare(da)
  })
  this.setData({ selectedDate: date, subject: store.getSettings().subject, viewMonth, monthLabel: formatMonth(date), students: students, week: getWeek(date) })
  this.refreshFilteredStudents()
    this.refreshLessons()
    this.refreshCalendar()
    if (makeupTodo) {
      this.setData({
        showForm: true, formDate: makeupTodo.date, selectedStudentIds: [makeupTodo.studentId],
        repeatWeekly: false, repeatWeeks: 8, repeatUntil: '', topic: ''
      })
    this.refreshLowWarning()
    }
  },
refreshLessons() {
  const data = store.getData()
  const lessons = data.schedule.filter((item) => !item.isDeleted && item.deletedAt == null && item.date === this.data.selectedDate).sort((a, b) => a.start.localeCompare(b.start)).map((item) => {
    let leaveNames = []
    if (store.lessonStudentIds(item).length > 1) {
      leaveNames = data.leaves.filter((leave) => leave.scheduleId === item.id).map((leave) => {
        const student = data.students.find((s) => s.id === leave.studentId)
        return student ? student.name : ""
      }).filter(Boolean)
    }
    return Object.assign({}, item, {
      displayNames: store.lessonStudentNames(item).join("、"),
      groupLabel: store.lessonGroupLabel(item),
      displayPrice: store.lessonTotalPrice(item),
      leaveLabel: leaveNames.length ? leaveNames.join("、") + "请假" : ""
    })
  })
  this.setData({ lessons })
},
  refreshCalendar() {
    const result = store.monthCalendar(store.getData(), this.data.viewMonth)
    const firstDay = store.weekdayOf(this.data.viewMonth + "-01")
    const leadingDays = (firstDay + 6) % 7
    const cells = Array.from({ length: leadingDays }, (_, index) => ({ key: `blank-start-${index}`, date: '', number: '' }))
    result.days.forEach(function (day) {
      cells.push(Object.assign({}, day, { key: day.date, number: Number(day.date.slice(8, 10)) }))
    })
    while (cells.length % 7) cells.push({ key: `blank-end-${cells.length}`, date: '', number: '' })
    this.setData({ calendarDays: cells })
  },
  selectDate(event) {
    const selectedDate = event.currentTarget.dataset.date
    if (!selectedDate) return
    const viewMonth = selectedDate.slice(0, 7)
    this.setData({ selectedDate, viewMonth, monthLabel: formatMonth(selectedDate), week: getWeek(selectedDate) })
    this.refreshLessons()
    this.refreshCalendar()
  },
  toggleView(event) {
    const viewMode = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.view
    this.setData({ viewMode })
  },
  shiftWeek(event) {
  const selectedDate = store.addDays(this.data.selectedDate, Number(event.currentTarget.dataset.offset) * 7)
    const viewMonth = selectedDate.slice(0, 7)
    this.setData({ selectedDate, viewMonth, monthLabel: formatMonth(selectedDate), week: getWeek(selectedDate) })
    this.refreshLessons()
    this.refreshCalendar()
  },
  shiftMonth(event) {
  const viewMonth = store.shiftMonthKey(this.data.viewMonth, Number(event.currentTarget.dataset.offset))
  const parts = viewMonth.split("-")
  const year = Number(parts[0]); const monthNumber = Number(parts[1])
  const selectedDay = Number(this.data.selectedDate.slice(8, 10)) || 1
  const lastDay = new Date(year, monthNumber, 0).getDate()
    const selectedDate = `${viewMonth}-${`${Math.min(selectedDay, lastDay)}`.padStart(2, '0')}`
    this.setData({ selectedDate, viewMonth, monthLabel: formatMonth(selectedDate), week: getWeek(selectedDate) })
    this.refreshLessons()
    this.refreshCalendar()
  },
  openForm() {
    if (!this.data.students.length) return showToast({ title: '请先添加在读学生', icon: 'none' })
  const formDate = this.data.selectedDate || store.localDate()
    this.setData({
      showForm: true, formDate: formDate, selectedStudentIds: [this.data.students[0].id],
      start: '18:00', end: '19:00', topic: '', repeatWeekdays: [store.weekdayOf(formDate)],
      repeatWeekly: false, repeatWeeks: 8, repeatUntil: ''
    })
    this.refreshLowWarning()
  },
  closeForm() {
    getApp().makeupTodo = null
    this.setData({ showForm: false, repeatWeekly: false, repeatWeeks: 8, repeatUntil: '', topic: '' })
  },
  openStudentPanel() {
    this.setData({ studentPanelVisible: true, draftSelectedStudentIds: studentDraft.openDraft(this.data.selectedStudentIds) })
  },
  toggleDraftStudent(event) {
    const id = event.currentTarget.dataset.id
    this.setData({ draftSelectedStudentIds: studentDraft.toggleDraft(this.data.draftSelectedStudentIds, id) })
  },
  confirmStudentPanel() {
    const confirmed = studentDraft.confirmDraft(this.data.draftSelectedStudentIds)
    if (!confirmed) return showToast({ title: '至少选一个学生', icon: 'none' })
    this.setData({ selectedStudentIds: confirmed, studentPanelVisible: false })
    this.refreshLowWarning()
  },
  cancelStudentPanel() {
    this.setData({ studentPanelVisible: false })
  },
  onStudentPanelVisibleChange(event) {
    if (!event.detail.visible) this.setData({ studentPanelVisible: false })
  },
  refreshLowWarning() {
    const lows = this.data.selectedStudentIds.map((id) => this.data.students.find((s) => s.id === id)).filter((s) => s && s.status === 'active' && s.remaining <= 2)
    const text = lows.length ? "⚠ " + lows.map((s) => s.name + "仅剩 " + s.remaining + " 节").join("、") : ""
    this.setData({ lowWarning: text })
  },
  refreshFilteredStudents() {
    const keyword = (this.data.studentSearch || "").trim()
    const grade = this.data.gradeFilterIndex > 0 ? this.data.gradeFilterOptions[this.data.gradeFilterIndex] : ""
    const filtered = this.data.students.filter(function (student) {
      if (grade && student.grade !== grade) return false
      if (keyword && student.name.indexOf(keyword) < 0 && (student.grade || "").indexOf(keyword) < 0) return false
      return true
    })
    this.setData({ filteredStudents: filtered })
  },
  inputStudentSearch(event) {
    this.setData({ studentSearch: event.detail.value })
    this.refreshFilteredStudents()
  },
  chooseGradeFilter(event) {
    this.setData({ gradeFilterIndex: Number(event.detail.value) })
    this.refreshFilteredStudents()
  },
  chooseFormDate(event) { this.setData({ formDate: event.detail.value }) },
  changeStart(event) { const value = timeValue.toHHmm(event.detail.value); if (value) this.setData({ start: value }) },
  changeEnd(event) { const value = timeValue.toHHmm(event.detail.value); if (value) this.setData({ end: value }) },
  inputTopic(event) { this.setData({ topic: event.detail.value }) },
  addLesson() {
  const selectedStudents = this.data.selectedStudentIds.map((id) => this.data.students.find((item) => item.id === id)).filter(Boolean)
  if (!selectedStudents.length) return showToast({ title: "请至少选一个学生", icon: "none" })
  const student = selectedStudents[0]
  const studentIds = selectedStudents.map((item) => item.id)
  const studentNames = selectedStudents.map((item) => item.name)
  const studentPrices = {}
  selectedStudents.forEach((item) => { studentPrices[item.id] = item.price })
    const { formDate, start, end, topic } = this.data
    const validTime = (time) => {
      const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
      return Boolean(match)
    }
    if (!formDate || !validTime(start) || !validTime(end) || start >= end) return showToast({ title: '请填写有效的上课时间', icon: 'none' })
    if (this.data.repeatWeekly) {
      const weeks = this.data.repeatUntil ? 0 : Number(this.data.repeatWeeks) || 0
      const opts = { studentId: student.id, studentName: student.name, price: student.price, studentIds: studentIds, studentNames: studentNames, studentPrices: studentPrices, weekdays: this.data.repeatWeekdays, batchId: store.makeId('b'), start: start, end: end, weeks: weeks, until: this.data.repeatUntil || "", topic: topic, startDate: formDate }
      let result = null
      store.updateData(function (data) { result = store.generateWeekly(data, opts) })
      this.refreshLessons()
      this.refreshCalendar()
      getApp().makeupTodo = null
      this.setData({ showForm: false, repeatWeekly: false, repeatWeeks: 8, repeatUntil: '' })
      const skippedText = result.skipped.length > 0 ? "，跳过 " + result.skipped.length + " 节，时间冲突：" + result.skipped.map(function (x) { return x.date }).join("、") + "" : ""
      wx.showModal({ title: "重复排课完成", content: "已生成 " + result.created.length + " 节" + skippedText, showCancel: false })
      return
    }
    const data = store.getData()
    const app = getApp()
    const makeupTodo = app.makeupTodo
    const leave = makeupTodo ? data.leaves.find(function (item) { return item.id === makeupTodo.leaveId }) : null
    const oldMakeup = leave && leave.makeupScheduleId
      ? data.schedule.find(function (item) {
        return item.id === leave.makeupScheduleId && item.makeupForLeaveId === leave.id &&
          !item.isDeleted && item.deletedAt == null
      })
      : null
    const conflict = data.schedule.some((item) =>
      (!oldMakeup || item.id !== oldMakeup.id) && !item.isDeleted && item.deletedAt == null &&
      item.date === formDate && start < item.end && end > item.start
    )
    if (conflict) return wx.showModal({ title: '时间冲突', content: '这个时间段已有课程安排，请调整上课时间。', showCancel: false })
    if (oldMakeup) store.softDelete(data, 'schedule', oldMakeup.id)
    data.schedule.unshift({
      id: store.makeId('p'), studentId: student.id, studentName: student.name, date: formDate, start, end, price: student.price,
    studentIds: studentIds, studentNames: studentNames, studentPrices: studentPrices,
      topic: topic.trim() || '课程', status: 'planned',
      makeupForLeaveId: makeupTodo ? makeupTodo.leaveId : null
    })
  if (makeupTodo) {
    if (leave) {
      leave.makeupScheduleId = data.schedule[0].id
      leave.makeupDate = formDate
      leave.nextTermMakeup = false
      leave.leaveHandlingMethod = "makeup"
      leave.makeupStatus = "pending"
      leave.processingStatus = "pendingMakeup"
      const source = leave.scheduleId ? data.schedule.find(function (item) { return item.id === leave.scheduleId }) : null
      if (source) {
        data.schedule[0].makeupSourceScheduleId = source.id
        data.schedule[0].makeupSourceDate = source.date
        data.schedule[0].makeupLabel = "补 " + Number(source.date.slice(5, 7)) + "月" + Number(source.date.slice(8, 10)) + "日请假的课"
        data.schedule[0].makeup = true
      }
    }
    app.makeupTodo = null
  }
    store.saveData(data)
    this.setData({
      showForm: false, selectedDate: formDate, viewMonth: formDate.slice(0, 7),
      monthLabel: formatMonth(formDate), week: getWeek(formDate),
      repeatWeekly: false, repeatWeeks: 8, repeatUntil: ''
    })
    this.refreshLessons()
    this.refreshCalendar()
    showToast({ title: '排课已添加', icon: 'success' })
  },
confirmLesson(event) {
  const id = event.currentTarget.dataset.id
  const lesson = this.data.lessons.find((item) => item.id === id)
  let result = null
  store.updateData(function (data) { result = store.confirmLesson(data, id) })
  if (!result || !result.ok) return wx.showModal({ title: "无法确认上课", content: (result && result.message) || "请稍后再试", showCancel: false })
  this.refreshLessons()
  this.refreshCalendar()
  this.openFlow(lesson, result.records || [])
},
  openFlow(lesson, records) {
  const list = Array.isArray(records) ? records : []
  const homework = {}
  const feedbacks = {}
  list.forEach(function (record) {
    homework[record.id] = record.homeworkDone === "done" ? "done" : (record.homeworkDone === "todo" ? "todo" : "none")
    feedbacks[record.id] = feedback.buildLessonFeedback(record)
  })
  this.setData({ showFlow: true, flowStep: 1, flowLesson: lesson || null, flowRecords: list, flowHomework: homework, flowFeedbacks: feedbacks, flowActiveFeedbackId: list.length ? list[0].id : "", flowSentenceGroups: [], flowSentenceGroupIndex: 0, showFlowSentencePicker: false })
},
flowNext() {
  if (this.data.flowStep < 3) this.setData({ flowStep: this.data.flowStep + 1 })
},
flowPrev() {
  if (this.data.flowStep > 1) this.setData({ flowStep: this.data.flowStep - 1 })
},
closeFlow() {
  this.setData({ showFlow: false, showFlowSentencePicker: false })
  this.refreshLessons()
  this.refreshCalendar()
},
chooseFlowHomework(event) {
  const id = event.currentTarget.dataset.id
  const status = event.currentTarget.dataset.status
  const value = status === "none" ? "" : status
  store.updateData(function (data) {
    const item = data.lessons.find(function (lesson) { return lesson.id === id })
    if (item) item.homeworkDone = value
  })
  const homework = Object.assign({}, this.data.flowHomework)
  homework[id] = status
  this.setData({ flowHomework: homework })
  this.refreshLessons()
},
chooseFlowFeedbackStudent(event) {
  this.setData({ flowActiveFeedbackId: event.currentTarget.dataset.id })
},
inputFlowFeedback(event) {
  const feedbacks = Object.assign({}, this.data.flowFeedbacks)
  feedbacks[this.data.flowActiveFeedbackId] = event.detail.value
  this.setData({ flowFeedbacks: feedbacks })
},
openFlowSentencePicker() {
  const record = this.data.flowRecords.find((item) => item.id === this.data.flowActiveFeedbackId) || this.data.flowRecords[0]
  if (!record) return
  const name = record.studentName || ""
  const templates = store.getTemplates().filter(function (item) { return item.category === "课后反馈" })
  const order = ["表现好", "一般", "需努力", "作业", "课程内容", "鼓励表扬", "需要家长配合"]
  const groups = []
  templates.forEach(function (item) {
    const groupName = item.group || "其他"
    let target = null
    groups.forEach(function (g) { if (g.group === groupName) target = g })
    if (!target) { target = { group: groupName, items: [] }; groups.push(target) }
    target.items.push({ id: item.id || item.name, group: groupName, text: store.renderTemplate(item, { studentName: name }) })
  })
  groups.sort(function (a, b) {
    const ai = order.indexOf(a.group)
    const bi = order.indexOf(b.group)
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi)
  })
  this.setData({ flowSentenceGroups: groups, flowSentenceGroupIndex: 0, showFlowSentencePicker: true })
},
chooseFlowSentenceGroup(event) {
  this.setData({ flowSentenceGroupIndex: Number(event.currentTarget.dataset.index) })
},
chooseFlowSentence(event) {
  const id = event.currentTarget.dataset.id
  let picked = null
  this.data.flowSentenceGroups.forEach(function (group) {
    group.items.forEach(function (item) { if (item.id === id) picked = item })
  })
  if (!picked) return
  const feedbacks = Object.assign({}, this.data.flowFeedbacks)
  const activeId = this.data.flowActiveFeedbackId
  feedbacks[activeId] = feedback.applyFeedbackSentence(feedbacks[activeId] || "", picked.group, picked.text)
  this.setData({ flowFeedbacks: feedbacks })
  showToast({ title: "已填入", icon: "success" })
},
closeFlowSentencePicker() {
  this.setData({ showFlowSentencePicker: false })
},
persistFlowFeedback() {
  const activeId = this.data.flowActiveFeedbackId
  const record = this.data.flowRecords.find((item) => item.id === activeId)
  const text = (this.data.flowFeedbacks[activeId] || "").trim()
  if (!record || !text) return false
  store.updateData(function (data) {
    data.feedbacks.unshift({ id: store.makeId("f"), studentId: record.studentId, text: text, date: store.localDate() })
  })
  return true
},
saveFlowFeedback() {
  if (this.persistFlowFeedback()) showToast({ title: "反馈已保存", icon: "success" })
  else showToast({ title: "反馈内容为空", icon: "none" })
},
finishFlow() {
  this.persistFlowFeedback()
  this.closeFlow()
},
  openRecords() { wx.navigateTo({ url: '/pages/records/index' }) },
  noop() {},

  toggleRepeat(event) {
    this.setData({ repeatWeekly: event.detail.value })
  },
  toggleRepeatWeekday(event) {
    const value = Number(event.currentTarget.dataset.value)
    const list = this.data.repeatWeekdays.slice()
    const index = list.indexOf(value)
    if (index > -1) {
      if (list.length === 1) return showToast({ title: '至少选一个星期', icon: 'none' })
      list.splice(index, 1)
    } else {
      list.push(value)
    }
    this.setData({ repeatWeekdays: list })
  },
  inputRepeatWeeks(event) {
    this.setData({ repeatWeeks: event.detail.value })
  },
  chooseRepeatUntil(event) {
    this.setData({ repeatUntil: event.detail.value })
  },
markLeave(event) {
  const id = event.currentTarget.dataset.id
  const data = store.getData()
  const schedule = data.schedule.find(function (item) { return item.id === id })
  const leaveStudents = (schedule ? store.lessonStudentIds(schedule) : []).map(function (studentId) {
    const student = data.students.find(function (item) { return item.id === studentId })
    return student ? { id: student.id, name: student.name, price: student.price } : { id: studentId, name: "", price: 0 }
  })
  const firstStudent = leaveStudents[0]
  this.setData({
    showLeave: true, leaveScheduleId: id, leaveMethod: "makeup", leaveReason: "",
    makeupDate: schedule ? store.addDays(schedule.date, 7) : store.localDate(7), refundAmount: firstStudent && firstStudent.price ? String(firstStudent.price) : "", nextTermMakeup: false,
    leaveStudents: leaveStudents, leaveStudentId: firstStudent ? firstStudent.id : null
  })
},
  closeLeave() { this.setData({ showLeave: false }) },
  chooseLeaveMethod(event) {
    const leaveMethod = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.method
    this.setData({ leaveMethod, nextTermMakeup: leaveMethod === 'makeup' ? this.data.nextTermMakeup : false })
  },
chooseLeaveStudent(event) {
  const id = event.currentTarget.dataset.id
  const student = this.data.leaveStudents.find(function (item) { return item.id === id })
  const patch = { leaveStudentId: id }
  if (this.data.leaveMethod === "refund" && student && student.price) patch.refundAmount = String(student.price)
  this.setData(patch)
},
  inputLeaveReason(event) { this.setData({ leaveReason: event.detail.value }) },
  chooseMakeupDate(event) { this.setData({ makeupDate: event.detail.value, nextTermMakeup: false }) },
  chooseOneWeek() {
    const schedule = store.getData().schedule.find((item) => item.id === this.data.leaveScheduleId)
    this.setData({ makeupDate: schedule ? store.addDays(schedule.date, 7) : store.localDate(7), nextTermMakeup: false })
  },
  chooseNextTerm(event) { this.setData({ nextTermMakeup: event.detail.value, makeupDate: event.detail.value ? '' : this.data.makeupDate }) },
  inputRefundAmount(event) { this.setData({ refundAmount: event.detail.value }) },
  submitLeave() {
    const that = this
    const data = store.getData()
    const schedule = data.schedule.find(function (item) { return item.id === that.data.leaveScheduleId })
    const student = schedule ? data.students.find(function (item) { return item.id === (that.data.leaveStudentId || schedule.studentId) }) : null
    let result = null
    store.updateData(function (current) {
      result = store.applyLeaveHandling(current, that.data.leaveScheduleId, that.data.leaveMethod, {
        reason: that.data.leaveReason,
      studentId: student ? student.id : (schedule ? schedule.studentId : null),
        makeupDate: that.data.makeupDate,
        nextTermMakeup: that.data.nextTermMakeup,
        refundAmount: Number(that.data.refundAmount),
        studentName: student ? student.name : (schedule ? schedule.studentName : '')
      })
    })
    if (!result || !result.ok) return wx.showModal({ title: '请假处理未完成', content: (result && result.message) || '请稍后再试', showCancel: false })
    that.setData({ showLeave: false })
    that.refreshLessons()
    that.refreshCalendar()
    showToast({ title: that.data.leaveMethod === 'refund' ? '已退费完结' : that.data.leaveMethod === 'cancel' ? '已取消不补' : '请假处理已保存', icon: 'success' })
  },
  deleteBatch(event) {
    const batchId = event.currentTarget.dataset.batch
    if (!batchId) return
    const data = store.getData()
    const count = data.schedule.filter(function (item) {
      return item.batchId === batchId && item.status !== 'completed' && !item.isDeleted && item.deletedAt == null
    }).length
    if (!count) return showToast({ title: '这批课次已处理', icon: 'none' })
    const that = this
    wx.showModal({
      title: '撤销整批排课',
      content: '将删除这批生成的 ' + count + ' 节课，可到回收站恢复，确定吗？',
      success: function (result) {
        if (!result.confirm) return
        store.updateData(function (d) { store.deleteBatch(d, batchId) })
        that.refreshLessons()
        that.refreshCalendar()
        showToast({ title: '已撤销 ' + count + ' 节', icon: 'success' })
      }
    })
  },
  deleteSchedule(event) {
    const id = event.currentTarget.dataset.id
    wx.showModal({
      title: '移入回收站',
      content: '该排课可在回收站恢复，确定移入吗？',
      success: (result) => {
        if (!result.confirm) return
        store.updateData((data) => store.softDelete(data, 'schedule', id))
        this.refreshLessons()
        this.refreshCalendar()
        showToast({ title: '已移入回收站', icon: 'success' })
      }
    })
  },
})

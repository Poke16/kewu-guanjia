const store = require('../../utils/store')
const dialog = require('../../utils/dialog')


Page({
  data: { status: 'active', query: '', subject: '', students: [], activeCount: 0, archivedCount: 0, dialogVisible: false },
  onShow() { this.refresh() },
  refresh() {
    const data = store.getData()
    const all = store.visibleStudents(data, { includeArchived: true })
    this.setData({
      subject: store.getSettings().subject,
      activeCount: store.visibleStudents(data).length,
      archivedCount: store.listArchivedStudents(data).length
    })
    this.filterStudents()
  },
  filterStudents() {
    const data = store.getData()
    const all = this.data.status === 'archived' ? store.listArchivedStudents(data) : store.visibleStudents(data)
    const query = this.data.query.trim().toLowerCase()
    const students = all
      .filter((student) => !query || student.name.toLowerCase().includes(query) || student.grade.toLowerCase().includes(query))
      .map((student) => ({ ...student, initial: student.name.charAt(0), renewal: student.status === 'active' && student.remaining <= 3, lowRemaining: student.status === "active" && student.remaining <= 2, forecast: store.predictRunOut(student, data), forecastText: store.formatForecastText(store.predictRunOut(student, data)) }))
    this.setData({ students })
  },
  chooseStatus(event) {
    const status = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.status
    this.setData({ status })
    this.filterStudents()
  },
  onSearch(event) { this.setData({ query: event.detail.value }); this.filterStudents() },
  openStudent(event) { wx.navigateTo({ url: `/pages/student-detail/index?id=${event.currentTarget.dataset.id}` }) },
  toggleArchive(event) {
    const { id, status } = event.currentTarget.dataset
    const archived = status !== 'archived'
    dialog.open(this, {
      title: archived ? '归档学生' : '恢复学生',
      content: archived ? '归档后该学生不会出现在排课选人列表中。确定归档吗？' : '确定恢复为在读学生吗？'
    }, () => {
      store.updateData((data) => {
        const student = data.students.find((item) => item.id === id)
        if (student) student.status = archived ? 'archived' : 'active'
      })
      this.refresh()
    })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) },
  addStudent() { wx.navigateTo({ url: '/pages/student-edit/index' }) },
  openTrials() { wx.navigateTo({ url: "/pages/trials/index" }) }
})

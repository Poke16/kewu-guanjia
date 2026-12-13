const showToast = require('../../utils/toast')
const dialog = require('../../utils/dialog')
const store = require('../../utils/store')

const GROUPS = [
  { key: 'students', title: '学生' },
  { key: 'lessons', title: '课次' },
  { key: 'income', title: '收入' }
]

function recordSummary(item) {
  if (item.collection === 'students') {
    return { title: item.name || '未命名学生', detail: item.grade || '学生档案' }
  }
  if (item.collection === 'income') {
    return { title: item.studentName || '其他收入', detail: `${item.date || ''} · ${item.note || `¥${item.amount || 0}`}` }
  }
  const detail = item.date ? `${item.date}${item.start ? ` · ${item.start}${item.end ? `-${item.end}` : ''}` : ''}` : (item.topic || item.reason || '')
  return { title: item.studentName || (item.collection === 'lessons' ? '课程记录' : '排课记录'), detail }
}

Page({
  data: { groups: GROUPS.map((group) => ({ ...group, records: [] })), dialogVisible: false },
  onShow() { this.refresh() },
  refresh() {
    const records = store.listRecycleBin(store.getData())
    const grouped = GROUPS.map((group) => ({
      ...group,
      records: records.filter((record) => {
        if (group.key === 'students' || group.key === 'income') return record.collection === group.key
        return record.collection !== 'students' && record.collection !== 'income'
      }).map((record) => ({
        ...record,
        ...recordSummary(record),
        deletedLabel: record.deletedAt ? store.formatBeijingTime(record.deletedAt) : ''
      }))
    }))
    this.setData({ groups: grouped })
  },
  restoreRecord(event) {
    const { collection, id } = event.currentTarget.dataset
    store.updateData((data) => {
      if (collection === 'lessons') store.restoreLessonRecord(data, id)
      else store.restoreRecord(data, collection, id)
    })
    this.refresh()
    showToast({ title: '已恢复', icon: 'success' })
  },
  deletePermanently(event) {
    const { collection, id } = event.currentTarget.dataset
    dialog.open(this, {
      title: '彻底删除',
      content: collection === 'students' ? '将永久删除学生及其关联课次、收入和记录，且无法恢复。确定继续吗？' : '彻底删除后无法恢复，确定继续吗？'
    }, () => {
      store.updateData((data) => {
        if (collection === 'students') {
          const lessonIds = data.lessons.filter((item) => item.studentId === id).map((item) => item.id)
          GROUPS.forEach((group) => {
            const items = data[group.key]
            if (Array.isArray(items)) data[group.key] = items.filter((item) => (
              item.id !== id &&
              item.studentId !== id &&
              item.deletedWithStudentId !== id &&
              !(group.key === 'income' && lessonIds.includes(item.lessonId))
            ))
          })
          ;['schedule', 'feedbacks', 'trials', 'scores', 'leaves', 'exams'].forEach((name) => {
            if (Array.isArray(data[name])) data[name] = data[name].filter((item) => item.studentId !== id && item.deletedWithStudentId !== id)
          })
        } else {
          data[collection] = data[collection].filter((item) => item.id !== id)
        }
      })
      this.refresh()
      showToast({ title: '已彻底删除', icon: 'success' })
    })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) }
})

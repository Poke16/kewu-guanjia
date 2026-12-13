const showToast = require('../../utils/toast')
const store = require('../../utils/store')
const subjectPresets = require('../../utils/subject-presets')

const LESSON_COUNT_OPTIONS = ['10', '20', '30', '40', '50']
const PRICE_OPTIONS = ['100', '120', '150', '180', '200', '250', '300']

function parseTags(value) {
  return value.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean)
}

Page({
  data: { id: '', isEdit: false, name: '', grade: '', gradeOptions: store.GRADE_OPTIONS, gradeIndex: -1, phone: '', address: '', goal: '', subject: '', totalLessons: '', lessonCountOptions: LESSON_COUNT_OPTIONS, lessonCountIndex: -1, remaining: '', price: '', priceOptions: PRICE_OPTIONS, priceIndex: -1, tags: '', tagOptions: [], selectedTags: [] },
  onLoad(options) {
    const data = store.getData()
    const subject = store.getSettings().subject
    const tagOptions = subjectPresets.getSubjectTags(subject)
    data.students.forEach((student) => {
      const tags = student.tags || []
      tags.forEach((tag) => {
        if (tagOptions.indexOf(tag) === -1) tagOptions.push(tag)
      })
    })
    this.setData({ tagOptions, subject })
    if (!options.id) return
    const student = data.students.find((item) => item.id === options.id)
    if (!student) return showToast({ title: '未找到该学生', icon: 'none' })
    this.setData({ id: student.id, isEdit: true, name: student.name || '', grade: student.grade || '', gradeIndex: this.data.gradeOptions.indexOf(student.grade), phone: student.phone || '', address: student.address || '', goal: student.goal == null ? '' : String(student.goal), totalLessons: student.totalLessons == null ? '' : String(student.totalLessons), lessonCountIndex: LESSON_COUNT_OPTIONS.indexOf(`${student.totalLessons}`), remaining: student.remaining == null ? '' : String(student.remaining), price: student.price == null ? '' : String(student.price), priceIndex: PRICE_OPTIONS.indexOf(`${student.price}`), tags: (student.tags || []).join(', '), selectedTags: student.tags || [] })
  },
  input(event) {
    const field = event.currentTarget.dataset.field
    const value = event.detail.value
    const update = { [field]: value }
    if (field === 'totalLessons') update.lessonCountIndex = LESSON_COUNT_OPTIONS.indexOf(value)
    if (field === 'price') update.priceIndex = PRICE_OPTIONS.indexOf(value)
    if (field === 'tags') update.selectedTags = parseTags(value)
    this.setData(update)
  },
  chooseGrade(event) { const index = Number(event.detail.value); this.setData({ grade: this.data.gradeOptions[index], gradeIndex: index }) },
  chooseLessonCount(event) {
    const index = Number(event.detail.value)
    this.setData({ totalLessons: LESSON_COUNT_OPTIONS[index], lessonCountIndex: index })
  },
  choosePrice(event) {
    const index = Number(event.detail.value)
    this.setData({ price: PRICE_OPTIONS[index], priceIndex: index })
  },
  toggleTag(event) {
    const tag = event.currentTarget.dataset.tag
    const selectedTags = this.data.selectedTags.includes(tag)
      ? this.data.selectedTags.filter((item) => item !== tag)
      : this.data.selectedTags.concat(tag)
    this.setData({ selectedTags, tags: selectedTags.join('，') })
  },
  save() {
    const { id, isEdit, name, grade, phone, address, goal, totalLessons, remaining, price, tags } = this.data
    const total = Number(totalLessons)
    const left = isEdit ? Number(remaining) : total
    const fee = Number(price)
    if (!(name || '').trim() || !(grade || '').trim() || !(totalLessons || '').trim() || (isEdit && !(remaining || '').trim()) || !(price || '').trim() || !total || !fee || left < 0 || left > total) return showToast({ title: '请检查姓名、年级和课时信息', icon: 'none' })
    store.updateData((data) => {
      if (isEdit) {
        const student = data.students.find((item) => item.id === id)
        if (!student) return showToast({ title: '未找到该学生', icon: 'none' })
        const consumed = Math.max(0, total - left)
        Object.assign(student, { name: (name || '').trim(), subject: this.data.subject, grade: (grade || '').trim(), phone: (phone || '').trim(), address: (address || '').trim(), goal: Number(goal) || 0, totalLessons: total, remaining: left, consumed, price: fee, tags: tags.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean) })
      } else {
        data.students.unshift({ id: store.makeId('s'), name: (name || '').trim(), subject: this.data.subject, grade: (grade || '').trim(), phone: (phone || '').trim(), address: (address || '').trim(), goal: Number(goal) || 0, totalLessons: total, remaining: left, consumed: total - left, price: fee, tags: tags.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean), status: 'active', color: '#edf3ff', createdAt: store.localDate() })
      }
    })
    showToast({ title: isEdit ? '学生资料已保存' : '学生已添加', icon: 'success' })
    setTimeout(() => wx.navigateBack(), 450)
  }
})

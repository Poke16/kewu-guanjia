const showToast = require('../../utils/toast')
const dialog = require('../../utils/dialog')
const store = require('../../utils/store')
const templatePresets = require('../../utils/template-presets')

Page({
  data: {
    categories: store.TEMPLATE_CATEGORIES,
    activeCategory: "确认上课",
    templates: [],
    visibleTemplates: [],
    subject: "",
    canImportGeneral: true,
    canDeleteGeneral: false,
    canImportSubject: false,
    canDeleteSubject: false,
    students: [],
    studentNames: [],
    studentIndex: 0,
    schedules: [],
    scheduleLabels: [],
    scheduleIndex: -1,
    context: { studentName: "", date: "", time: "", amount: "" },
    editingId: null,
    editorName: "",
    editorCategory: "确认上课",
    editorCategoryIndex: 0,
    editorContent: "",
    generatedText: "",
    showEditor: false,
    dialogVisible: false
  },
  onLoad(options) {
    const data = store.getData()
    const students = store.visibleStudents(data).filter(function (item) { return item.status === "active" })
    const schedules = data.schedule.filter(function (item) {
      return !item.isDeleted && item.deletedAt == null && item.status !== "completed" && item.status !== "cancelled"
    }).sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || "")) || String(a.start || "").localeCompare(String(b.start || "")) })
    const scheduleLabels = schedules.map(function (item) {
      return [item.date, item.start, item.studentName].filter(Boolean).join(" · ")
    })
    const date = options && options.date ? options.date : ""
    let scheduleIndex = date
      ? schedules.findIndex(function (item) { return item.date === date })
      : schedules.findIndex(function (item) { return !!item.date })
    const selectedSchedule = scheduleIndex >= 0 ? schedules[scheduleIndex] : null
    const matchedStudentIndex = selectedSchedule
      ? students.findIndex(function (item) { return item.id === selectedSchedule.studentId })
      : -1
    const studentIndex = matchedStudentIndex >= 0 ? matchedStudentIndex : 0
    const context = {
      studentName: selectedSchedule && matchedStudentIndex < 0
        ? (selectedSchedule.studentName || "")
        : (students[studentIndex] ? students[studentIndex].name : ""),
      date: date || store.localDate(),
      time: "",
      amount: ""
    }
    if (selectedSchedule) {
      context.date = selectedSchedule.date || context.date || store.localDate()
      context.time = selectedSchedule.start || ""
      context.amount = selectedSchedule.price == null ? "" : String(selectedSchedule.price)
    }
    const category = store.TEMPLATE_CATEGORIES.indexOf(options && options.category) >= 0 ? options.category : "确认上课"
    const templates = store.getTemplates()
    this.setData({
      templates: templates,
      activeCategory: category,
      visibleTemplates: templates.filter(function (item) { return item.category === category }),
      students: students,
      studentNames: students.map(function (item) { return item.name }),
      studentIndex: studentIndex,
      schedules: schedules,
      scheduleLabels: scheduleLabels,
      scheduleIndex: scheduleIndex,
      context: context
    })
    this.refreshTemplates()
  },
  onShow() { this.refreshTemplates() },
  refreshTemplates() {
    const templates = store.getTemplates()
    const subject = store.getSettings().subject
    const generalImported = templates.some((item) => item.packageId === "general")
    const subjectPackageId = "subject:" + subject
    const subjectImported = templates.some((item) => item.packageId === subjectPackageId)
    this.setData({
      templates: templates,
      visibleTemplates: templates.filter((item) => item.category === this.data.activeCategory),
      subject: subject,
      canImportGeneral: !generalImported,
      canDeleteGeneral: generalImported,
      canImportSubject: Boolean(subject && templatePresets.getSubjectTemplates(subject).length && !subjectImported),
      canDeleteSubject: Boolean(subject && subjectImported)
    })
  },
  importPackage(packageType) {
    const subject = store.getSettings().subject
    const packageId = packageType === "general" ? "general" : "subject:" + subject
    const templates = packageType === "general"
      ? templatePresets.GENERAL_TEMPLATES
      : templatePresets.getSubjectTemplates(subject)
    if (!templates.length) return showToast({ title: "当前学科暂无示例包", icon: "none" })
    const current = store.getTemplates()
    if (current.some((item) => item.packageId === packageId)) {
      this.refreshTemplates()
      return showToast({ title: "示例包已导入", icon: "none" })
    }
    const now = new Date().toISOString()
    const imported = templates.map((item) => Object.assign({}, item, {
      id: store.makeId("tpl"),
      packageId: packageId,
      createdAt: now,
      updatedAt: now
    }))
    store.saveTemplates(current.concat(imported))
    this.refreshTemplates()
    showToast({ title: "已导入 " + imported.length + " 条示例", icon: "success" })
  },
  importGeneralPackage() { this.importPackage("general") },
  importSubjectPackage() { this.importPackage("subject") },
  deletePackage(packageType) {
    const packageId = packageType === "general" ? "general" : "subject:" + store.getSettings().subject
    const name = packageType === "general" ? "通用" : store.getSettings().subject
    dialog.open(this, {
      title: "删除" + name + "示例包",
      content: "将删除该示例包中的全部模板，确定继续吗？"
    }, () => {
      store.saveTemplates(store.getTemplates().filter((item) => item.packageId !== packageId))
      this.refreshTemplates()
      showToast({ title: "示例包已删除", icon: "success" })
    })
  },
  deleteGeneralPackage() { this.deletePackage("general") },
  deleteSubjectPackage() { this.deletePackage("subject") },
  selectCategory(event) {
    const activeCategory = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.category
    this.setData({
      activeCategory: activeCategory,
      visibleTemplates: this.data.templates.filter(function (item) { return item.category === activeCategory })
    })
  },
  chooseStudent(event) {
    const studentIndex = Number(event.detail.value)
    const student = this.data.students[studentIndex]
    this.setData({
      studentIndex: studentIndex,
      "context.studentName": student ? student.name : ""
    })
  },
  chooseSchedule(event) {
    const scheduleIndex = Number(event.detail.value)
    const schedule = this.data.schedules[scheduleIndex]
    const studentIndex = this.data.students.findIndex((item) => item.id === (schedule && schedule.studentId))
    const student = studentIndex >= 0 ? this.data.students[studentIndex] : null
    this.setData({
      scheduleIndex: scheduleIndex,
      studentIndex: studentIndex >= 0 ? studentIndex : this.data.studentIndex,
      context: {
        studentName: student ? student.name : (schedule && schedule.studentName) || "",
        date: (schedule && schedule.date) || store.localDate(),
        time: schedule && schedule.start || "",
        amount: schedule && schedule.price != null ? String(schedule.price) : ""
      }
    })
  },
  inputContext(event) {
    const field = event.currentTarget.dataset.field
    this.setData({ ["context." + field]: event.detail.value })
  },
  useTemplate(event) {
    const template = this.data.templates.find((item) => item.id === event.currentTarget.dataset.id)
    if (!template) return showToast({ title: "模板不存在或已删除", icon: "none" })
    const generatedText = store.renderTemplate(template, this.data.context)
    this.setData({ generatedText: generatedText })
    wx.setClipboardData({
      data: generatedText,
      success: () => showToast({ title: "话术已复制", icon: "success" }),
      fail: () => showToast({ title: "复制失败，请重试", icon: "none" })
    })
  },
  inputGenerated(event) { this.setData({ generatedText: event.detail.value }) },
  copyGenerated() {
    if (!this.data.generatedText) return showToast({ title: "请先选用模板", icon: "none" })
    wx.setClipboardData({
      data: this.data.generatedText,
      success: () => showToast({ title: "话术已复制", icon: "success" }),
      fail: () => showToast({ title: "复制失败，请重试", icon: "none" })
    })
  },
  addTemplate() {
    this.setData({
      editingId: "",
      editorName: "",
      editorCategory: this.data.activeCategory,
      editorCategoryIndex: store.TEMPLATE_CATEGORIES.indexOf(this.data.activeCategory),
      editorContent: "",
      showEditor: true
    })
  },
  editTemplate(event) {
    const template = this.data.templates.find((item) => item.id === event.currentTarget.dataset.id)
    if (!template) return
    this.setData({
      editingId: template.id,
      editorName: template.name,
      editorCategory: template.category,
      editorCategoryIndex: store.TEMPLATE_CATEGORIES.indexOf(template.category),
      editorContent: template.content,
      showEditor: true
    })
  },
  inputEditorName(event) { this.setData({ editorName: event.detail.value }) },
  inputEditorContent(event) { this.setData({ editorContent: event.detail.value }) },
  chooseEditorCategory(event) {
    const editorCategoryIndex = Number(event.detail.value)
    this.setData({
      editorCategoryIndex: editorCategoryIndex,
      editorCategory: store.TEMPLATE_CATEGORIES[editorCategoryIndex]
    })
  },
  saveTemplate() {
    const name = this.data.editorName.trim()
    const content = this.data.editorContent.trim()
    if (!name || !content) return showToast({ title: "请填写模板名称和内容", icon: "none" })
    const changes = { category: this.data.editorCategory, name: name, content: content }
    if (this.data.editingId) store.updateTemplate(this.data.editingId, changes)
    else store.addTemplate(changes)
    this.setData({ editingId: null, showEditor: false })
    this.refreshTemplates()
    showToast({ title: "模板已保存", icon: "success" })
  },
  cancelEdit() { this.setData({ editingId: null, showEditor: false }) },
  removeTemplate(event) {
    const id = event.currentTarget.dataset.id
    dialog.open(this, {
      title: "删除模板",
      content: "删除后无法恢复，确定删除吗？"
    }, () => {
      store.deleteTemplate(id)
      this.refreshTemplates()
      showToast({ title: "模板已删除", icon: "success" })
    })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) },
})

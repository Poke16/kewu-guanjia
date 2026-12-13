const test = require("node:test")
const assert = require("node:assert/strict")
const store = require("../utils/store.js")
const subjectPresets = require("../utils/subject-presets.js")
const calendarSync = require("../utils/calendar-sync.js")
const feedback = require("../utils/feedback.js")
const studentCards = require("../utils/student-cards.js")

test("teacher and subject settings have neutral defaults and normalized signatures", () => {
  assert.deepEqual(
    [store.emptySettings().subject, store.emptySettings().teacherName, store.emptySettings().signature],
    ["", "老师", "老师"]
  )
  assert.deepEqual(
    [store.normalizeSettings({ teacherName: " 王老师 ", signature: "" }).teacherName, store.normalizeSettings({ teacherName: " 王老师 ", signature: "" }).signature],
    ["王老师", "王老师"]
  )
})

test("saved teacher profile synchronizes app state and all generated signatures", () => {
  const previousWx = global.wx
  const previousGetApp = global.getApp
  const app = { globalData: { subject: "" } }
  const saved = new Map()
  global.wx = {
    getStorageSync: key => saved.get(key),
    setStorageSync: (key, value) => saved.set(key, value)
  }
  global.getApp = () => app
  try {
    store.saveSettings({ subject: "数学", teacherName: "王老师" })
    assert.equal(app.globalData.subject, "数学")
    assert.equal(feedback.buildLessonFeedback({
      date: "2026-01-02",
      studentName: "小明",
      topic: "课程主题",
      performance: "表现良好"
    }).includes("老师：王老师"), true)

    const canvasTexts = []
    const ctx = {
      setFillStyle() {}, setFontSize() {}, setTextAlign() {}, fillRect() {},
      fillText(text) { canvasTexts.push(text) },
      measureText(text) { return { width: String(text).length * 20 } },
      draw() {}
    }
    feedback.drawFeedbackCard(ctx, { date: "2026-01-02", studentName: "小明" })
    assert.equal(canvasTexts.includes("王老师"), true)

    const reportTexts = []
    studentCards.drawReportCard({
      setFillStyle() {}, setFontSize() {}, setTextAlign() {}, fillRect() {},
      fillText(text) { reportTexts.push(text) }, draw() {}
    }, {
      height: 1000,
      period: "2026-01-01 至 2026-01-31",
      nameLines: ["小明"],
      scoreLines: [],
      stats: { totalLessons: 0, attendanceRate: null, homeworkCompletionRate: null }
    }, store.getSettings().signature)
    assert.equal(reportTexts.includes("王老师"), true)

    const message = store.buildTomorrowMessage({
      schedule: [{ id: "p1", date: "2026-01-02", start: "09:00", end: "10:00", studentId: "s1" }],
      students: [{ id: "s1", name: "小明" }]
    }, "2026-01-02")
    assert.equal(message.includes("—— 王老师"), true)
  } finally {
    if (previousWx === undefined) delete global.wx
    else global.wx = previousWx
    if (previousGetApp === undefined) delete global.getApp
    else global.getApp = previousGetApp
  }
})

test("subject presets return independent tag lists and allow an unset subject", () => {
  assert.equal(subjectPresets.SUBJECT_OPTIONS.length, 13)
  assert.deepEqual(subjectPresets.getSubjectTags(""), ["预习", "复习", "错题", "拓展"])
  const tags = subjectPresets.getSubjectTags("数学")
  tags.push("临时标签")
  assert.equal(subjectPresets.getSubjectTags("数学").includes("临时标签"), false)
})

test("calendar titles follow the configured subject or use neutral wording", () => {
  const previousWx = global.wx
  const saved = new Map([[store.SETTINGS_KEY, Object.assign(store.emptySettings(), { subject: "数学" })]])
  global.wx = {
    getStorageSync: key => saved.get(key),
    setStorageSync: (key, value) => saved.set(key, value)
  }
  try {
    const event = calendarSync.toPhoneCalendarEvent({
      id: "p1",
      date: "2026-01-02",
      start: "09:30",
      end: "10:30",
      studentNames: ["小明"]
    })
    assert.equal(event.title, "数学课：小明")
    saved.set(store.SETTINGS_KEY, store.emptySettings())
    assert.equal(calendarSync.toPhoneCalendarEvent({
      id: "p2",
      date: "2026-01-02",
      start: "09:30",
      end: "10:30",
      studentNames: ["小明"]
    }).title, "上课：小明")
  } finally {
    if (previousWx === undefined) delete global.wx
    else global.wx = previousWx
  }
})

test("template example packages are optional, repeat-safe, and removable as a whole", () => {
  let definition
  const previousPage = global.Page
  const previousWx = global.wx
  const previousGetCurrentPages = global.getCurrentPages
  const saved = new Map([[store.SETTINGS_KEY, Object.assign(store.emptySettings(), { subject: "数学" })]])
  global.Page = value => { definition = value }
  global.wx = {
    getStorageSync: key => saved.get(key),
    setStorageSync: (key, value) => saved.set(key, value)
  }
  global.getCurrentPages = () => [{
    selectComponent: () => ({ show: () => {} })
  }]

  try {
    require("../pages/templates/index.js")
    const page = Object.assign({
      data: Object.assign({}, definition.data),
      setData(changes) { Object.assign(this.data, changes) }
    }, definition)

    page.refreshTemplates()
    assert.equal(page.data.canImportGeneral, true)
    page.importGeneralPackage()
    const generalCount = store.getTemplates().filter(item => item.packageId === "general").length
    assert.equal(generalCount, 12)
    page.importGeneralPackage()
    assert.equal(store.getTemplates().filter(item => item.packageId === "general").length, generalCount)

    page.importSubjectPackage()
    assert.equal(store.getTemplates().filter(item => item.packageId === "subject:数学").length, 3)
    page.deleteGeneralPackage()
    page.onDialogConfirm()
    assert.equal(store.getTemplates().some(item => item.packageId === "general"), false)
    assert.equal(store.getTemplates().filter(item => item.packageId === "subject:数学").length, 3)
  } finally {
    if (previousPage === undefined) delete global.Page
    else global.Page = previousPage
    if (previousWx === undefined) delete global.wx
    else global.wx = previousWx
    if (previousGetCurrentPages === undefined) delete global.getCurrentPages
    else global.getCurrentPages = previousGetCurrentPages
    delete require.cache[require.resolve("../pages/templates/index.js")]
  }
})

const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const store = require("../utils/store.js")
const exportUtils = require("../utils/export.js")

const ROOT = path.join(__dirname, "..")

test("makeId stays unique when the clock and random source repeat", () => {
  const originalNow = Date.now
  const originalRandom = Math.random
  Date.now = () => 1700000000000
  Math.random = () => 0.5
  try {
    const ids = Array.from({ length: 1000 }, () => store.makeId("tpl"))
    assert.equal(new Set(ids).size, ids.length)
    assert.match(ids[0], /^tpl1700000000000-1-500000000$/)
  } finally {
    Date.now = originalNow
    Math.random = originalRandom
  }
})



test("statement CSV omits settlement totals", () => {
  const previousWx = global.wx
  let csv = ""
  global.wx = {
    env: { USER_DATA_PATH: "/tmp" },
    getFileSystemManager: () => ({
      writeFile: options => {
        csv = options.data
        options.success()
      }
    }),
    shareFileMessage: () => {},
    setClipboardData: () => {}
  }
  try {
    exportUtils.exportStatementCsv({
      month: "2026-01",
      lessons: 4,

      total: 800,
      settled: 500,
      unsettled: 300,
      byStudent: [{ name: "小明", lessons: 4, amount: 800 }]
    })
    assert.match(csv, /月份/)
    assert.match(csv, /小明/)
    assert.doesNotMatch(csv, /已结算|待结算/)
  } finally {
    if (previousWx === undefined) delete global.wx
    else global.wx = previousWx
  }
})

test("records use TDesign swipe actions and student tags remain display-only", () => {
  const recordsWxml = fs.readFileSync(path.join(ROOT, "pages/records/index.wxml"), "utf8")
  const recordsWxss = fs.readFileSync(path.join(ROOT, "pages/records/index.wxss"), "utf8")
  const recordsJs = fs.readFileSync(path.join(ROOT, "pages/records/index.js"), "utf8")
  const recordsConfig = JSON.parse(fs.readFileSync(path.join(ROOT, "pages/records/index.json"), "utf8"))
  assert.match(recordsWxml, /<t-swipe-cell\b/)
  assert.match(recordsWxml, /<view slot="right" class="swipe-actions">[\s\S]*?编辑[\s\S]*?移入回收站/)
  assert.match(recordsWxml, /t-class="swipe-action swipe-action-delete" size="extra-small"/)
  assert.match(recordsWxss, /\.swipe-actions \{[^}]*width:352rpx;/)
  assert.match(recordsWxss, /\.swipe-action \{[^}]*width:176rpx;[^}]*white-space:nowrap;/)
  assert.match(recordsWxml, /class="record-actions"/)
  assert.doesNotMatch(recordsWxml, /bindtouch(?:start|end)|record-open/)
  assert.doesNotMatch(recordsJs, /touchStart|touchEnd|activeId/)
  assert.equal(recordsConfig.usingComponents["t-swipe-cell"], "tdesign-miniprogram/swipe-cell/swipe-cell")

  const studentsWxml = fs.readFileSync(path.join(ROOT, "pages/students/index.wxml"), "utf8")
  const studentsJs = fs.readFileSync(path.join(ROOT, "pages/students/index.js"), "utf8")
  assert.doesNotMatch(studentsWxml, /tag-list|chooseTag|data-tag=/)
  assert.match(studentsWxml, /class="tag-line"[^>]*>[\s\S]*?item\.tags/)
  assert.doesNotMatch(studentsJs, /chooseTag|\btag:|\btags:/)
})

test("all TDesign tab bars are wrapped in safe-margin containers", () => {
  const pagesDir = path.join(ROOT, "pages")
  const pageFiles = fs.readdirSync(pagesDir)
    .map(name => path.join(pagesDir, name, "index.wxml"))
    .filter(file => fs.existsSync(file))

  for (const file of pageFiles) {
    const source = fs.readFileSync(file, "utf8")
    const tabs = (source.match(/<t-tabs\b/g) || []).length
    const safeContainers = (source.match(/class="tabs-safe(?:[- "])/g) || []).length
    assert.equal(safeContainers, tabs, path.relative(ROOT, file) + " must give each tab bar a safe-margin container")
  }
})

test("schedule date selectors and lesson steps use TDesign components", () => {
  const scheduleWxml = fs.readFileSync(path.join(ROOT, "pages/schedule/index.wxml"), "utf8")
  const scheduleConfig = JSON.parse(fs.readFileSync(path.join(ROOT, "pages/schedule/index.json"), "utf8"))
  assert.doesNotMatch(scheduleWxml, /<t-calendar/)
  assert.match(scheduleWxml, /month-day/)
  assert.match(scheduleWxml, /bindtap="selectDate"/)
  assert.match(scheduleWxml, /month-day-dot/)
  assert.doesNotMatch(scheduleWxml, /<t-steps/)
  assert.match(scheduleWxml, /flow-step/)
})

test("student form preserves input fields and adds picker shortcuts and selectable tags", () => {
  const formWxml = fs.readFileSync(path.join(ROOT, "pages/student-edit/index.wxml"), "utf8")
  const formJs = fs.readFileSync(path.join(ROOT, "pages/student-edit/index.js"), "utf8")
  assert.match(formWxml, /class="form-row"><text>年级<\/text><td-picker/)
  assert.match(formWxml, /range="{{lessonCountOptions}}"[^>]*bind:change="chooseLessonCount"/)
  assert.match(formWxml, /range="{{priceOptions}}"[^>]*bind:change="choosePrice"/)
  assert.match(formWxml, /wx:for="{{tagOptions}}"/)
  assert.match(formJs, /selectedTags/)
  assert.match(formJs, /tags: selectedTags\.join\('，'\)/)
})

test("student score entry uses one form row per field and keeps score names shrinkable", () => {
  const detailWxml = fs.readFileSync(path.join(ROOT, "pages/student-detail/index.wxml"), "utf8")
  const detailWxss = fs.readFileSync(path.join(ROOT, "pages/student-detail/index.wxss"), "utf8")
  const scoreCardStart = detailWxml.indexOf('t-class="card score-card"')
  const scoreCardEnd = detailWxml.indexOf("</t-cell-group>", scoreCardStart)
  const scoreCard = detailWxml.slice(scoreCardStart, scoreCardEnd)
  const scorePopupStart = detailWxml.indexOf('<t-popup visible="{{showScoreForm}}"')
  const scorePopupEnd = detailWxml.indexOf("</t-popup>", scorePopupStart)
  const scorePopup = detailWxml.slice(scorePopupStart, scorePopupEnd)
  assert.equal((scoreCard.match(/class="form-row"/g) || []).length, 0)
  assert.match(scoreCard, /bind:tap="openScoreForm"/)
  assert.equal((scorePopup.match(/class="form-row"/g) || []).length, 4)
  assert.match(scorePopup, /placement="bottom"/)
  assert.match(scorePopup, /t-button t-class="button-primary score-submit"[^>]*>记成绩/)
  assert.doesNotMatch(detailWxml, /class="score-form"/)
  assert.match(detailWxss, /\.score-row > text:first-child \{[^}]*flex:1;[^}]*min-width:0;/)
  assert.doesNotMatch(detailWxss, /\.score-form|\.score-input \{|\.scoreDate/)
})

test("inline template and trial creation forms use bottom popups", () => {
  const templatesWxml = fs.readFileSync(path.join(ROOT, "pages/templates/index.wxml"), "utf8")
  const templatesConfig = JSON.parse(fs.readFileSync(path.join(ROOT, "pages/templates/index.json"), "utf8"))
  assert.match(templatesWxml, /<t-popup visible="{{showEditor}}" placement="bottom" bind:visible-change="cancelEdit">/)
  assert.doesNotMatch(templatesWxml, /<t-cell-group wx:if="{{showEditor}}"/)
  assert.match(templatesWxml, /bind:tap="saveTemplate"[^>]*>保存/)
  assert.match(templatesWxml, /bind:tap="cancelEdit"[^>]*>取消/)
  assert.equal(templatesConfig.usingComponents["t-popup"], "tdesign-miniprogram/popup/popup")

  const trialsWxml = fs.readFileSync(path.join(ROOT, "pages/trials/index.wxml"), "utf8")
  const trialsJs = fs.readFileSync(path.join(ROOT, "pages/trials/index.js"), "utf8")
  const trialsConfig = JSON.parse(fs.readFileSync(path.join(ROOT, "pages/trials/index.json"), "utf8"))
  assert.match(trialsWxml, /<t-popup visible="{{showForm}}" placement="bottom" bind:visible-change="closeForm">/)
  assert.doesNotMatch(trialsWxml, /<t-cell-group wx:if="{{showForm}}"/)
  assert.match(trialsWxml, /bind:tap="addTrial"[^>]*>保存/)
  assert.match(trialsWxml, /bind:tap="closeForm"[^>]*>取消/)
  assert.match(trialsJs, /closeForm:\s*function\s*\(\)\s*\{\s*this\.setData\(\{\s*showForm:\s*false/)
  assert.equal(trialsConfig.usingComponents["t-popup"], "tdesign-miniprogram/popup/popup")
})

test("trial loop lives only on the trials page and student detail uses the approved title", () => {
  const studentsWxml = fs.readFileSync(path.join(ROOT, "pages/students/index.wxml"), "utf8")
  assert.equal(studentsWxml.indexOf('<view wx:for="{{trials}}"'), -1, "students page no longer lists trials")
  assert.doesNotMatch(studentsWxml, /试听学生/)
  assert.match(studentsWxml, /试听管理/)

  const trialsWxml = fs.readFileSync(path.join(ROOT, "pages/trials/index.wxml"), "utf8")
  const trialStart = trialsWxml.indexOf('<t-cell-group wx:for="{{trials}}"')
  assert.notEqual(trialStart, -1, "trial loop is present")
  assert.ok(trialsWxml.slice(trialStart).includes('class="trial-note"'))

  const detailWxml = fs.readFileSync(path.join(ROOT, "pages/student-detail/index.wxml"), "utf8")
  assert.match(detailWxml, /成绩记录/)
  assert.doesNotMatch(detailWxml, /成绩进步曲线/)
})

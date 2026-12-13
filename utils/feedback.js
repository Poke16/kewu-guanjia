// 课后反馈：文字版一键生成 + canvas 反馈卡图片。
const store = require("./store.js")
function homeworkStatusText(lesson) {
  if (lesson.homeworkDone === "done") return "已完成"
  if (lesson.homeworkDone === "todo") return "未完成"
  return "未布置"
}
function buildLessonFeedback(lesson) {
  const studentName = lesson.studentName || ""
  const lines = ["【课后反馈】" + lesson.date, "学生：" + studentName, "课程内容：" + (lesson.topic || ""), "课堂表现：" + (lesson.performance || ""), "作业：" + (lesson.homework || "无") ]
  lines.push("作业完成：" + homeworkStatusText(lesson))
  lines.push("老师：" + store.getSettings().signature)
  return lines.join(String.fromCharCode(10))
}
function wrapText(ctx, text, maxWidth) {
  const result = []
  let line = ""
  for (let i = 0; i < text.length; i++) {
    const next = line + text[i]
    if (ctx.measureText(next).width > maxWidth && line) { result.push(line); line = text[i] }
    else line = next
  }
  if (line) result.push(line)
  return result
}
function drawFeedbackCard(ctx, lesson) {
  const W = 750; const H = 1000
  ctx.setFillStyle("#ffffff"); ctx.fillRect(0, 0, W, H)
  ctx.setFillStyle("#0052d9"); ctx.fillRect(0, 0, W, 150)
  ctx.setFillStyle("#ffffff"); ctx.setFontSize(40); ctx.setTextAlign("center"); ctx.fillText("课后反馈", W / 2, 70)
  ctx.setFontSize(26); ctx.fillText(lesson.date || "", W / 2, 115)
  ctx.setTextAlign("left")
  let y = 210
  function row(label, text) {
    ctx.setFillStyle("#0052d9"); ctx.setFontSize(30); ctx.fillText(label, 50, y)
    ctx.setFillStyle("#222222"); ctx.setFontSize(30)
    const lines = wrapText(ctx, String(text || ""), 620)
    lines.forEach(function (line) { y += 44; ctx.fillText(line, 50, y) })
    y += 30
  }
  row("学生", lesson.studentName || "")
  row("课程内容", lesson.topic || "")
  row("课堂表现", lesson.performance || "")
  row("作业", lesson.homework || "无")
  row("作业完成", homeworkStatusText(lesson))
  ctx.setFillStyle("#0052d9"); ctx.setFontSize(30); ctx.setTextAlign("right"); ctx.fillText(store.getSettings().signature, W - 50, H - 60)
  ctx.draw()
}
function generateFeedbackImage(page, lesson, done) {
  try {
    const ctx = wx.createCanvasContext("feedbackCanvas", page)
    drawFeedbackCard(ctx, lesson)
    setTimeout(function () {
      wx.canvasToTempFilePath({
        canvasId: "feedbackCanvas",
        success: function (res) { done(null, res.tempFilePath) },
        fail: function (err) { done(err || new Error("生成图片失败")) }
      }, page)
    }, 300)
  } catch (err) { done(err) }
}
function saveFeedbackImage(tempFilePath, done) {
  wx.saveImageToPhotosAlbum({
    filePath: tempFilePath,
    success: function () { done(null) },
    fail: function (err) { done(err || new Error("保存失败")) }
  })
}

function shareFeedbackImage(tempFilePath, done) {
  if (!tempFilePath) return done(new Error("图片未生成"))
  wx.shareFileMessage({
    filePath: tempFilePath,
    success: function () { done(null) },
    fail: function (err) { done(err || new Error("分享失败")) }
  })
}

function feedbackLinePrefix(group) {
  if (group === "表现好" || group === "一般" || group === "需努力") return "课堂表现："
  if (group === "作业") return "作业："
  if (group === "课程内容") return "课程内容："
  return ""
}

function applyFeedbackSentence(text, group, sentence) {
  const prefix = feedbackLinePrefix(group)
  const newLine = prefix ? prefix + sentence : sentence
  if (!String(text || "").trim()) return newLine
  const lines = String(text).split("\n")
  if (prefix) {
    const index = lines.findIndex(function (line) { return line.indexOf(prefix) === 0 })
    if (index >= 0) {
      lines[index] = newLine
      return lines.join("\n")
    }
  }
  const teacherIndex = lines.findIndex(function (line) { return line.indexOf("老师：") === 0 })
  if (teacherIndex >= 0) lines.splice(teacherIndex, 0, newLine)
  else lines.push(newLine)
  return lines.join("\n")
}
module.exports = { buildLessonFeedback: buildLessonFeedback, homeworkStatusText: homeworkStatusText, drawFeedbackCard: drawFeedbackCard, generateFeedbackImage: generateFeedbackImage, saveFeedbackImage: saveFeedbackImage, shareFeedbackImage: shareFeedbackImage, applyFeedbackSentence: applyFeedbackSentence }

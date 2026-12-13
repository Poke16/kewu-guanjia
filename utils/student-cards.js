function wrapText(ctx, text, maxWidth) {
  const result = []
  let line = ""
  for (let i = 0; i < text.length; i++) {
    const next = line + text[i]
    if (ctx.measureText(next).width > maxWidth && line) {
      result.push(line)
      line = text[i]
    } else {
      line = next
    }
  }
  if (line) result.push(line)
  return result
}

function layoutReportCard(ctx, report) {
  const stats = report.stats
  const name = String(report.studentName || "")
  const period = report.startDate + " 至 " + report.endDate
  const scores = Array.isArray(stats.progressHighlights) ? stats.progressHighlights : []
  const scoreLines = []
  ctx.setFontSize(26)
  if (!scores.length) {
    scoreLines.push("暂无成绩记录")
  } else {
    scores.forEach(function (score) {
      const date = score.date || "日期未记录"
      const label = score.name || "成绩"
      const value = score.score === undefined || score.score === null ? "未记录" : score.score
      const max = score.max === undefined || score.max === null ? "" : "/" + score.max
      scoreLines.push.apply(scoreLines, wrapText(ctx, date + " " + label + "：" + value + max, 620))
    })
  }
  ctx.setFontSize(30)
  const nameLines = wrapText(ctx, name, 520)
  const height = Math.max(1000, 760 + (nameLines.length - 1) * 44 + scoreLines.length * 42)
  return { height: height, period: period, nameLines: nameLines, scoreLines: scoreLines, stats: stats }
}

function drawReportCard(ctx, layout, signature) {
  const W = 750
  const H = layout.height
  const stats = layout.stats
  ctx.setFillStyle("#ffffff"); ctx.fillRect(0, 0, W, H)
  ctx.setFillStyle("#0052d9"); ctx.fillRect(0, 0, W, 150)
  ctx.setFillStyle("#ffffff"); ctx.setFontSize(40); ctx.setTextAlign("center"); ctx.fillText("学期结课报告", W / 2, 70)
  ctx.setFontSize(26); ctx.fillText(layout.period, W / 2, 115)
  ctx.setTextAlign("left")

  let y = 220
  ctx.setFillStyle("#0052d9"); ctx.setFontSize(30); ctx.fillText("学生", 50, y)
  ctx.setFillStyle("#222222")
  layout.nameLines.forEach(function (line, index) { ctx.fillText(line, 180, y + index * 44) })
  y += layout.nameLines.length * 44 + 36

  const metrics = [
    ["本学期总课次", String(stats.totalLessons) + " 次"],
    ["出勤率", stats.attendanceRate === null ? "暂无记录" : String(stats.attendanceRate) + "%"],
    ["作业完成率", stats.homeworkCompletionRate === null ? "暂无记录" : String(stats.homeworkCompletionRate) + "%"]
  ]
  metrics.forEach(function (row) {
    ctx.setFillStyle("#0052d9"); ctx.setFontSize(30); ctx.fillText(row[0], 50, y)
    ctx.setFillStyle("#222222"); ctx.setTextAlign("right"); ctx.fillText(row[1], W - 50, y); ctx.setTextAlign("left")
    y += 72
  })

  y += 18
  ctx.setFillStyle("#0052d9"); ctx.setFontSize(30); ctx.fillText("成绩进步要点", 50, y)
  ctx.setFillStyle("#222222"); ctx.setFontSize(26)
  y += 48
  layout.scoreLines.forEach(function (line) {
    ctx.fillText(line, 50, y)
    y += 42
  })
  ctx.setFillStyle("#0052d9"); ctx.setFontSize(30); ctx.setTextAlign("right"); ctx.fillText(signature || "老师", W - 50, H - 60)
  ctx.setTextAlign("left")
  ctx.draw()
}

function renderCanvasToTempFile(page, canvasId, heightKey, height, draw, done) {
  page.setData({ [heightKey]: height }, function () {
    try {
      const ctx = wx.createCanvasContext(canvasId, page)
      draw(ctx)
      setTimeout(function () {
        wx.canvasToTempFilePath({
          canvasId: canvasId,
          x: 0,
          y: 0,
          width: 750,
          height: height,
          destWidth: 750,
          destHeight: height,
          success: function (res) { done(null, res.tempFilePath) },
          fail: function (err) { done(err || new Error("生成图片失败")) }
        }, page)
      }, 300)
    } catch (err) {
      done(err)
    }
  })
}

module.exports = {
  layoutReportCard: layoutReportCard,
  drawReportCard: drawReportCard,
  renderCanvasToTempFile: renderCanvasToTempFile
}

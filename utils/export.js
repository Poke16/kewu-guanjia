const showToast = require("./toast")
// 导出工具：CSV 导出 + JSON 备份导出/导入。
const store = require("./store.js")
const NL = String.fromCharCode(10)
function exportCsv(fileName, rows) {
  const csvContent = rows.map(function (row) {
    return row.map(function (cell) { return "\"" + String(cell == null ? "" : cell).replace(/"/g, "\"\"") + "\"" }).join(",")
  }).join(NL)
  const fs = wx.getFileSystemManager()
  const filePath = wx.env.USER_DATA_PATH + "/" + fileName
  fs.writeFile({
    filePath: filePath, data: csvContent, encoding: "utf8",
    success: function () { wx.shareFileMessage({ filePath: filePath, success: function () {}, fail: function () { wx.setClipboardData({ data: filePath }) } }) },
    fail: function () { showToast({ title: "导出失败", icon: "none" }) }
  })
}
function exportBackupJson(done) {
  try {
    const data = store.getData()
    const payload = store.exportData(data)
    const json = JSON.stringify(payload, null, 2)
    const fs = wx.getFileSystemManager()
    const filePath = wx.env.USER_DATA_PATH + "/kewu-guanjia-backup-" + store.localDate() + ".json"
    fs.writeFile({
      filePath: filePath, data: json, encoding: "utf8",
      success: function () {
        wx.shareFileMessage({ filePath: filePath, success: function () { done(null, filePath) }, fail: function () { done(null, filePath) } })
      },
      fail: function (err) { done(err || new Error("写入备份文件失败")) }
    })
  } catch (err) { done(err) }
}
function importBackupJson(done) {
  wx.chooseMessageFile({
    count: 1, type: "file", extension: ["json"],
    success: function (res) {
      const file = res.tempFiles && res.tempFiles[0]
      if (!file) { done(new Error("未选择文件")); return }
      const fs = wx.getFileSystemManager()
      fs.readFile({
        filePath: file.path, encoding: "utf8",
        success: function (readRes) {
          try {
            const parsed = JSON.parse(readRes.data)
            const data = store.importData(parsed)
            store.saveData(data)
            done(null, data)
          } catch (err) { done(err) }
        },
        fail: function (err) { done(err || new Error("读取备份文件失败")) }
      })
    },
    fail: function (err) { done(err || new Error("未选择文件")) }
  })
}
function exportStatementCsv(statement) {
  const rows = [["月份", statement.month], ["上课节数", statement.lessons], ["总收入", statement.total], [], ["学生", "节数", "收入"]]
  statement.byStudent.forEach(function (row) { rows.push([row.name, row.lessons, row.amount]) })
  exportCsv("statement-" + statement.month + ".csv", rows)
}
module.exports = { exportCsv: exportCsv, exportBackupJson: exportBackupJson, importBackupJson: importBackupJson, exportStatementCsv: exportStatementCsv }

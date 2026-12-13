function open(page, options, onConfirm) {
  page._dialogConfirmHandler = typeof onConfirm === "function" ? onConfirm : null
  page.setData({
    dialogVisible: true,
    dialogTitle: options.title || "",
    dialogContent: options.content || "",
    dialogConfirmBtn: options.confirmButtonText || "确定",
    dialogCancelBtn: options.showCancel === false ? false : (options.cancelButtonText || "取消")
  })
}

function confirm(page) {
  const onConfirm = page._dialogConfirmHandler
  page._dialogConfirmHandler = null
  page.setData({ dialogVisible: false })
  if (onConfirm) onConfirm()
}

function cancel(page) {
  page._dialogConfirmHandler = null
  page.setData({ dialogVisible: false })
}

module.exports = { open, confirm, cancel }

const showToast = require('../../utils/toast')
const dialog = require('../../utils/dialog')
const store = require('../../utils/store')
const { exportCsv, exportStatementCsv } = require('../../utils/export')

Page({
  data: { total: 0, lessonTotal: 0, change: 0, trend: [], maxTrend: 1, monthLabel: '', showStatement: false, statementMonth: '', statement: null, paymentFilter: 'all', incomes: [], dialogVisible: false },
  onShow() { this.refresh() },
  refresh() {
    const data = store.getData()
    const today = store.localDate()
    const monthKey = store.localDate().slice(0, 7)
  const prevKey = store.shiftMonthKey(monthKey, -1)
    const incomes = data.income.filter((item) => !item.isDeleted && item.deletedAt == null)
    const thisMonth = incomes.filter((item) => item.date.startsWith(monthKey))
    const lastMonth = store.netIncome(incomes.filter((item) => item.date && item.date.startsWith(prevKey)))
    const total = store.netIncome(thisMonth)
    const trend = Array.from({ length: 7 }, (_, index) => {
    const date = store.addDays(today, -(6 - index))
      const amount = store.netIncome(incomes.filter((item) => item.date === date))
      return { label: `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`, amount, height: amount }
    })
    const maxTrend = Math.max(1, ...trend.map((item) => item.amount))
    trend.forEach((item) => { item.height = Math.max(8, item.amount / maxTrend * 150) })
    const statement = store.monthlyStatement({
      ...data,
      income: incomes,
      lessons: data.lessons.filter((item) => !item.isDeleted && item.deletedAt == null)
    }, monthKey)
    this.setData({
      total,
      lessonTotal: store.netIncome(thisMonth.filter((item) => item.type === 'lesson' || item.type === 'recharge')),
      change: lastMonth ? Math.round((total - lastMonth) / lastMonth * 100) : (total ? 100 : 0),
      trend, maxTrend, monthLabel: `${Number(today.slice(0, 4))}年${Number(today.slice(5, 7))}月`, statementMonth: monthKey, statement,
      incomes: this.filterIncomeRows(incomes, this.data.paymentFilter)
    })
  },
  filterIncomeRows(incomes, filter) {
    const filtered = filter === 'unpaid'
      ? store.listUnpaidIncome({ income: incomes })
      : incomes.filter((item) => filter === 'all' || item.paymentStatus !== 'unpaid')
    return filtered
      .slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  },
  choosePaymentFilter(event) {
    const paymentFilter = event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.currentTarget.dataset.status
    const data = store.getData()
    const incomes = data.income.filter((item) => !item.isDeleted && item.deletedAt == null)
    this.setData({ paymentFilter, incomes: this.filterIncomeRows(incomes, paymentFilter) })
  },
  togglePayment(event) {
    const id = event.currentTarget.dataset.id
    store.updateData((data) => {
      const income = data.income.find((item) => item.id === id)
      if (!income) return
      income.paymentStatus = income.paymentStatus === 'unpaid' ? 'paid' : 'unpaid'
      income.paidAt = income.paymentStatus === 'paid' ? new Date().toISOString() : null
    })
    this.refresh()
  },
  urgePayment(event) {
    const id = event.currentTarget.dataset.id
    const data = store.getData()
    const income = data.income.find((item) => item.id === id)
    if (!income) return showToast({ title: '未找到收入记录', icon: 'none' })
    wx.setClipboardData({
      data: store.buildUrgeMessage(income, data),
      success: () => showToast({ title: '催费话术已复制', icon: 'success' }),
      fail: () => showToast({ title: '复制失败，请重试', icon: 'none' })
    })
  },
  deleteIncome(event) {
    const id = event.currentTarget.dataset.id
    dialog.open(this, {
      title: '移入回收站',
      content: '收入记录可在回收站恢复，确定移入吗？'
    }, () => {
      store.updateData((data) => store.softDelete(data, 'income', id))
      this.refresh()
      showToast({ title: '已移入回收站', icon: 'success' })
    })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) },
  exportReport() {
    const data = store.getData()
    const month = store.localDate().slice(0, 7)
    const rows = data.income.filter((item) => !item.isDeleted && item.deletedAt == null && item.date.startsWith(month))
    exportCsv(`teacher-income-${month}.csv`, [
      ['日期', '类型', '学生', '说明', '金额（元）'],
      ...rows.map((item) => [item.date, item.type === 'refund' ? '退款' : (item.type === 'lesson' || item.type === 'recharge' ? '课时收入' : '其他收入'), item.studentName, item.note, item.amount])
    ])
  },
  toggleStatement() { this.setData({ showStatement: !this.data.showStatement }) },
  chooseStatementMonth(event) {
    const month = event.detail.value
    const data = store.getData()
    const statement = store.monthlyStatement({
      ...data,
      income: data.income.filter((item) => !item.isDeleted && item.deletedAt == null),
      lessons: data.lessons.filter((item) => !item.isDeleted && item.deletedAt == null)
    }, month)
    this.setData({ statementMonth: month, statement })
  },
  exportStatement() { if (this.data.statement) exportStatementCsv(this.data.statement) }
})

const store = require("../../utils/store.js");
const CHART_COLORS = { chartGridColor: "#DCE4EF", chartSeriesColor: "#0052d9", chartAxisTextColor: "#64748B" }

Page({
  data: {
    month: "",
    monthLabel: "",
    stats: null,
    series: [],
    hasData: false
  },
  onShow: function () {
    this.refresh();
  },
  onLoad: function () {
  },
  refresh: function () {
    const data = store.getData();
    const month = this.data.month || store.localDate().slice(0, 7);
    const stats = store.dashboardStats(data, month);
    const series = stats.series || [];
    const hasData = stats.activeCount > 0 || stats.refunds.length > 0 || series.some(function (s) { return s.income !== 0 || s.lessons > 0; });
    this.setData({
      month: month,
      monthLabel: month.slice(0, 4) + "年" + Number(month.slice(5, 7)) + "月",
      stats: stats,
      series: series,
      hasData: hasData
    });
    const that = this;
    setTimeout(function () { that.drawCharts(); }, 300);
  },
  chooseMonth: function (e) {
    this.setData({ month: e.detail.value });
    this.refresh();
  },
  drawCharts: function () {
    const series = this.data.series || [];
    if (series.length === 0) { return; }
    // 浅色单套：图表颜色见文件顶部的 CHART_COLORS
    const chartColors = CHART_COLORS;
  let W = 340;
  let H = 190;
  try {
    const sys = wx.getSystemInfoSync();
    const unit = sys.windowWidth / 750;
    W = Math.max(200, Math.round(sys.windowWidth - 112 * unit));
    H = Math.round(W * 190 / 340);
  } catch (err) {}
    try {
      const ctx = wx.createCanvasContext("incomeChart", this);
      const padL = 34;
      const padB = 26;
      const padT = 14;
      const maxIncome = Math.max.apply(null, series.map(function (s) { return s.income; }).concat([0]));
      const minIncome = Math.min.apply(null, series.map(function (s) { return s.income; }).concat([0]));
      const incomeRange = maxIncome - minIncome || 1;
      ctx.setStrokeStyle(chartColors.chartGridColor);
      ctx.setLineWidth(1);
      for (let i = 0; i <= 4; i++) {
        const y = padT + (H - padT - padB) * i / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(W - 6, y);
        ctx.stroke();
      }
      const xs = series.map(function (s, i) { return padL + (W - padL - 10) * i / (series.length - 1 || 1); });
      const ys = series.map(function (s) { return padT + (H - padT - padB) * (maxIncome - s.income) / incomeRange; });
      ctx.setStrokeStyle(chartColors.chartSeriesColor);
      ctx.setLineWidth(3);
      ctx.beginPath();
      xs.forEach(function (x, i) { if (i === 0) { ctx.moveTo(x, ys[i]); } else { ctx.lineTo(x, ys[i]); } });
      ctx.stroke();
      ctx.setFillStyle(chartColors.chartSeriesColor);
      xs.forEach(function (x, i) { ctx.beginPath(); ctx.arc(x, ys[i], 4, 0, Math.PI * 2); ctx.fill(); });
      ctx.setFillStyle(chartColors.chartAxisTextColor);
      ctx.setFontSize(20);
      ctx.setTextAlign("center");
      series.forEach(function (s, i) { ctx.fillText(s.month.slice(5) + "月", xs[i], H - 6); });
      ctx.setTextAlign("left");
      ctx.fillText("¥" + maxIncome, 2, padT + 8);
      if (minIncome < 0) { ctx.fillText("¥" + minIncome, 2, H - padB); }
      ctx.draw();
    } catch (err) {}
    try {
      const ctx2 = wx.createCanvasContext("lessonChart", this);
      const padL = 34;
      const padB = 26;
      const padT = 14;
      const maxLessons = Math.max.apply(null, series.map(function (s) { return s.lessons; }).concat([1]));
      ctx2.setFillStyle(chartColors.chartSeriesColor);
      const bw = (W - padL - 10) / series.length;
      series.forEach(function (s, i) {
        const h = (H - padT - padB) * s.lessons / maxLessons;
        const x = padL + i * bw + bw * 0.2;
        ctx2.fillRect(x, H - padB - h, bw * 0.6, h);
      });
      ctx2.setFillStyle(chartColors.chartAxisTextColor);
      ctx2.setFontSize(20);
      ctx2.setTextAlign("center");
      series.forEach(function (s, i) { ctx2.fillText(s.month.slice(5) + "月", padL + i * bw + bw / 2, H - 6); });
      ctx2.draw();
    } catch (err) {}
  }
});

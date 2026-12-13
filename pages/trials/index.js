const showToast = require('../../utils/toast')
const store = require("../../utils/store.js");

Page({
  data: {
    trials: [],
    filter: "全部",
    filters: ["全部", "待跟进", "已联系", "已报名", "已放弃"],
    showForm: false,
    name: "",
    grade: "",
    gradeOptions: store.GRADE_OPTIONS,
    gradeIndex: -1,
    parentPhone: "",
    trialDate: "",
    note: ""
  },
  onShow: function () {
    this.refresh();
  },
  refresh: function () {
    const data = store.getData() || {};
    const all = store.listTrials(data);
    const filter = this.data.filter;
    const list = filter === "全部" ? all : all.filter(function (t) { return t.status === filter; });
    this.setData({ trials: list.slice().reverse() });
  },
  chooseFilter: function (e) {
    const filter = e.detail && e.detail.value !== undefined
      ? e.detail.value
      : e.currentTarget.dataset.filter;
    this.setData({ filter: filter });
    this.refresh();
  },
  toggleForm: function () {
    this.setData({ showForm: this.data.showForm === false });
  },
  closeForm: function () {
    this.setData({ showForm: false });
  },
  inputName: function (e) { this.setData({ name: e.detail.value }); },
  chooseGrade: function (e) { const index = Number(e.detail.value); this.setData({ grade: this.data.gradeOptions[index], gradeIndex: index }); },
  inputPhone: function (e) { this.setData({ parentPhone: e.detail.value }); },
  inputNote: function (e) { this.setData({ note: e.detail.value }); },
  chooseTrialDate: function (e) { this.setData({ trialDate: e.detail.value }); },
  addTrial: function () {
    const that = this;
    const name = (this.data.name || "").trim();
    if (name === "") {
      showToast({ title: "请填写试听学生姓名", icon: "none" });
      return;
    }
    store.updateData(function (data) {
      data.trials = data.trials || [];
      data.trials.push({
        id: store.makeId("t"),
        name: name,
        grade: that.data.grade || "",
        parentPhone: that.data.parentPhone || "",
        trialDate: that.data.trialDate || store.localDate(),
        note: that.data.note || "",
        status: "待跟进",
        createdAt: store.localDate()
      });
      return data;
    });
    this.setData({ showForm: false, name: "", grade: "", gradeIndex: -1, parentPhone: "", trialDate: "", note: "" });
    this.refresh();
    showToast({ title: "已登记试听" });
  },
  setStatus: function (e) {
    const id = e.currentTarget.dataset.id;
    const status = e.currentTarget.dataset.status;
    store.updateData(function (data) {
      const t = (data.trials || []).find(function (x) { return x.id === id; });
      if (t) { t.status = status; }
      return data;
    });
    this.refresh();
    showToast({ title: "状态已更新为" + status });
  },
  convert: function (e) {
    const id = e.currentTarget.dataset.id;
    let created = null;
    store.updateData(function (data) {
      created = store.convertTrial(data, id);
      return data;
    });
    if (created === null) {
      showToast({ title: "转换失败", icon: "none" });
      return;
    }
    this.refresh();
    showToast({ title: "已转为正式学生" });
  }
});

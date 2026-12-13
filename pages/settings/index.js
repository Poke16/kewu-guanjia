const showToast = require('../../utils/toast')
const dialog = require('../../utils/dialog')
const store = require('../../utils/store')
const subjectPresets = require('../../utils/subject-presets')
Page({
  data: {
    subjectOptions: ["暂不设置"].concat(subjectPresets.SUBJECT_OPTIONS),
    subjectIndex: 0,
    subject: "",
    customSubject: "",
    teacherName: "老师",
    signature: "老师",
    cloudStatus: "本地模式",
    cloudEnvId: "",
    tomorrowTemplateId: "",
    renewalTemplateId: "",
    classReminderTemplateId: "",
    classReminderEnabled: false,
    dialogVisible: false
  },
  onShow() {
    const settings = store.getSettings()
    const savedSubjectIndex = subjectPresets.SUBJECT_OPTIONS.indexOf(settings.subject)
    const subjectIndex = !settings.subject
      ? 0
      : savedSubjectIndex < 0
        ? this.data.subjectOptions.length - 1
        : savedSubjectIndex + 1
    this.setData({
      subject: settings.subject,
      subjectIndex,
      customSubject: subjectIndex === this.data.subjectOptions.length - 1 ? settings.subject : "",
      teacherName: settings.teacherName,
      signature: settings.signature,
      cloudEnvId: settings.cloudEnvId,
      tomorrowTemplateId: settings.tomorrowTemplateId,
      renewalTemplateId: settings.renewalTemplateId,
      classReminderTemplateId: settings.classReminderTemplateId,
      classReminderEnabled: settings.classReminderEnabled
    })
    const cloudStatus = require('../../utils/cloud').getCloudStatus()
    this.setData({ cloudStatus: cloudStatus.available ? "云同步已开启" : "本地模式，未开通云开发" })
  },
  chooseSubject(event) {
    const subjectIndex = Number(event.detail.value)
    const isCustom = subjectIndex === this.data.subjectOptions.length - 1
    this.setData({
      subjectIndex,
      subject: subjectIndex === 0 ? "" : isCustom ? this.data.customSubject : this.data.subjectOptions[subjectIndex],
      customSubject: isCustom ? this.data.customSubject : ""
    })
  },
  inputCustomSubject(event) {
    const customSubject = event.detail.value
    this.setData({ customSubject, subject: customSubject.trim() })
  },
  inputTeacherName(event) {
    const teacherName = event.detail.value
    const signature = this.data.signature === this.data.teacherName ? teacherName : this.data.signature
    this.setData({ teacherName, signature })
  },
  inputSignature(event) { this.setData({ signature: event.detail.value }) },
  inputCloudEnv(event) { this.setData({ cloudEnvId: event.detail.value }) },
  inputTomorrowTemplate(event) { this.setData({ tomorrowTemplateId: event.detail.value }) },
  inputRenewalTemplate(event) { this.setData({ renewalTemplateId: event.detail.value }) },
  inputClassReminderTemplate(event) { this.setData({ classReminderTemplateId: event.detail.value }) },
  saveSettings() {
    const cloud = require('../../utils/cloud')
    const settings = store.saveSettings({
      subject: this.data.subjectIndex === 0
        ? ""
        : this.data.subjectIndex === this.data.subjectOptions.length - 1
          ? this.data.customSubject.trim()
          : this.data.subjectOptions[this.data.subjectIndex],
      teacherName: this.data.teacherName,
      signature: this.data.signature,
      cloudEnvId: this.data.cloudEnvId,
      tomorrowTemplateId: this.data.tomorrowTemplateId,
      renewalTemplateId: this.data.renewalTemplateId,
      classReminderTemplateId: this.data.classReminderTemplateId,
      classReminderEnabled: Boolean(this.data.classReminderTemplateId && store.getSettings().classReminderEnabled),
      subscribePrompted: store.getSettings().subscribePrompted,
      subscribeRejected: store.getSettings().subscribeRejected
    })
    const result = cloud.configureEnvironment(settings.cloudEnvId)
    this.setData({
      subject: settings.subject,
      teacherName: settings.teacherName,
      signature: settings.signature,
      cloudEnvId: settings.cloudEnvId,
      tomorrowTemplateId: settings.tomorrowTemplateId,
      renewalTemplateId: settings.renewalTemplateId,
      classReminderTemplateId: settings.classReminderTemplateId,
      classReminderEnabled: settings.classReminderEnabled,
      cloudStatus: result.available ? "云同步已开启" : "本地模式，未开通云开发"
    })
    if (settings.cloudEnvId) {
      if (result.available) {
        cloud.syncAll(store.getData())
        cloud.registerSubscribe()
        showToast({ title: "云设置已保存并已尝试同步", icon: "none" })
      } else {
        showToast({ title: "云初始化失败，已使用本地缓存", icon: "none" })
      }
    } else {
      showToast({ title: "已保存订阅设置，云同步保持关闭", icon: "none" })
    }
  },
  exportBackup() { const exp = require('../../utils/export'); wx.showLoading({ title: "正在导出" }); exp.exportBackupJson(function (err, filePath) { wx.hideLoading(); if (err) { showToast({ title: "导出失败", icon: "none" }) } else { showToast({ title: "备份文件已生成，可分享保存", icon: "none" }) } }) },
  importBackup() {
    dialog.open(this, {
      title: "恢复导入",
      content: "导入会覆盖当前全部数据，确定从备份文件恢复吗？"
    }, () => {
      const exp = require('../../utils/export')
      exp.importBackupJson((err) => {
        if (err) {
          dialog.open(this, { title: "导入失败", content: err.message || "备份文件格式不正确", showCancel: false })
        } else {
          this.onShow()
          showToast({ title: "已恢复备份数据", icon: "success" })
        }
      })
    })
  },
  onDialogConfirm() { dialog.confirm(this) },
  onDialogCancel() { dialog.cancel(this) }
})

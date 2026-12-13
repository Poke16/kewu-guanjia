const store = require('./utils/store')
const cloud = require('./utils/cloud')

App({
  onLaunch() {
    try { cloud.initCloud() } catch (err) {}
    store.getData()
    this.globalData.subject = store.getSettings().subject
  },
  globalData: {
    subject: ''
  }
})

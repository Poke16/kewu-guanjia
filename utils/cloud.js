const showToast = require("./toast")
// 云同步：本地缓存为主，云端为共享租户数据源。
// 只补缺失记录/字段，不清空、不删除、不按 openid 分用户过滤。
const SYNC_COLLECTIONS = ["students", "schedule", "lessons", "income", "feedbacks", "trials", "scores", "leaves", "exams"]
const STORAGE_KEY = "kewu-guanjia-v1"
const PAGE_SIZE = 20
const MAX_READ_PAGES = 500
let cloudReady = false
let cloudTried = false
let currentEnv = ""

function getSettings() {
  try {
    const store = require("./store.js")
    return store.getSettings()
  } catch (err) {
    return { cloudEnvId: "" }
  }
}

function initCloud() {
  const settings = getSettings()
  const env = settings.cloudEnvId || ""
  if (!env) {
    cloudReady = false
    cloudTried = true
    currentEnv = ""
    return false
  }
  if (cloudTried && currentEnv === env) return cloudReady
  cloudTried = true
  currentEnv = env
  try {
    if (typeof wx === "undefined" || !wx.cloud || typeof wx.cloud.init !== "function") {
      cloudReady = false
      return false
    }
    wx.cloud.init({ env: env, traceUser: true })
    cloudReady = true
  } catch (err) {
    cloudReady = false
  }
  return cloudReady
}

function getCloudStatus() {
  const settings = getSettings()
  return { available: initCloud(), env: settings.cloudEnvId || "" }
}

function configureEnvironment(envId) {
  const store = require("./store.js")
  const settings = store.saveSettings(Object.assign({}, store.getSettings(), { cloudEnvId: String(envId || "").trim() }))
  cloudTried = false
  cloudReady = false
  currentEnv = ""
  if (!settings.cloudEnvId) return { ok: true, available: false }
  return { ok: true, available: initCloud() }
}

function recordKey(item, index) {
  if (item && item.id != null) return String(item.id)
  return "row-" + index
}

function mergeRecords(localList, cloudList) {
  const local = Array.isArray(localList) ? localList : []
  const cloud = Array.isArray(cloudList) ? cloudList : []
  const merged = []
  cloud.forEach(function (cloudItem) {
    if (!cloudItem || typeof cloudItem !== "object") return
    const key = recordKey(cloudItem, merged.length)
    const localItem = local.find(function (item, index) {
      return recordKey(item, index) === key
    })
    merged.push(Object.assign({}, cloudItem, localItem || {}))
  })
  local.forEach(function (item, index) {
    if (!item || typeof item !== "object") return
    const key = recordKey(item, index)
    if (!merged.some(function (mergedItem, mergedIndex) {
      return recordKey(mergedItem, mergedIndex) === key
    })) merged.push(Object.assign({}, item))
  })
  return merged
}

function setDoc(coll, key, value) {
  if (!coll || typeof coll.doc !== "function") return Promise.resolve(false)
  const doc = coll.doc(key)
  if (doc && typeof doc.set === "function") {
    try {
      const result = doc.set({ data: value })
      if (result && typeof result.then === "function") return result.then(function () { return true }).catch(function () { return false })
    } catch (err) {}
  }
  return Promise.resolve(false)
}

function showFallbackToast() {
  if (typeof wx === "undefined") return
  showToast({ title: "云同步失败，已使用本地缓存", icon: "none", duration: 2500 })
}

function isMissingCollectionError(err) {
  const code = String(err && (err.errCode || err.code) || "")
  const message = String(err && (err.errMsg || err.message) || "").toLowerCase()
  return code === "DATABASE_COLLECTION_NOT_EXIST"
    || (message.indexOf("collection") !== -1 && /(not exist|not found|doesn't exist|不存在)/.test(message))
}

function syncAll(data) {
  if (!initCloud()) return Promise.resolve({ ok: false, reason: "no-cloud" })
  if (!data || typeof data !== "object") return Promise.resolve({ ok: false, reason: "no-data" })
  const localSnapshot = JSON.stringify(data)
  const syncData = JSON.parse(localSnapshot)
  let failed = false
  const db = wx.cloud.database()
  const tasks = SYNC_COLLECTIONS.map(function (name) {
    let coll
    return Promise.resolve().then(function () {
      coll = db.collection(name)
      const query = coll.where({})
      if (!query.limit) return coll.get()
      const rows = []
      let offset = 0
      let pagesRead = 0
      function readPage() {
        return query.limit(PAGE_SIZE).skip(offset).get().then(function (res) {
          pagesRead++
          const page = res && Array.isArray(res.data) ? res.data : []
          rows.push.apply(rows, page)
          if (page.length < PAGE_SIZE) return { data: rows }
          if (pagesRead >= MAX_READ_PAGES) return Promise.reject(new Error("cloud-read-page-limit-exceeded"))
          offset += page.length
          return readPage()
        })
      }
      return readPage()
    }).catch(function (err) {
      return isMissingCollectionError(err) ? { data: [] } : { data: null }
    }).then(function (res) {
      if (!res || res.data == null) throw new Error("cloud-read-failed")
      const cloudRows = res.data
      const localRows = Array.isArray(syncData[name]) ? syncData[name] : []
      const cloudObjects = cloudRows.map(function (row) {
        const item = Object.assign({}, row)
        delete item._id
        delete item._openid
        if (!item.id && row._id) item.id = row._id
        return item
      })
      const merged = mergeRecords(localRows, cloudObjects)
      syncData[name] = merged
      return Promise.all(merged.map(function (item, index) {
        const key = recordKey(item, index)
        return setDoc(coll, key, item)
      })).then(function (results) {
        if (results.some(function (ok) { return !ok })) throw new Error("cloud-write-failed")
      })
    }).catch(function () {
      failed = true
      throw new Error("sync-failed")
    })
  })
  return Promise.all(tasks.map(function (task) {
    return task.catch(function () { return false })
  })).then(function (results) {
    const ok = results.every(function (item) { return item !== false })
    if (ok) {
      let latestLocal
      try { latestLocal = wx.getStorageSync(STORAGE_KEY) } catch (err) {
        return { ok: false, reason: "local-read-failed" }
      }
      let writeData = syncData
      if (JSON.stringify(latestLocal) !== localSnapshot) {
        const latest = latestLocal && typeof latestLocal === "object" ? latestLocal : {}
        writeData = Object.assign({}, latest)
        SYNC_COLLECTIONS.forEach(function (name) {
          const latestRows = Array.isArray(latest[name]) ? latest[name] : []
          // Keep the latest local edits made while this sync was in flight.
          writeData[name] = mergeRecords(latestRows, syncData[name])
        })
      }
      try { wx.setStorageSync(STORAGE_KEY, writeData) } catch (err) {}
      return { ok: true }
    }
    if (failed) showFallbackToast()
    return { ok: false, reason: "sync-failed" }
  })
}

function registerSubscribe() {
  if (!initCloud()) return Promise.resolve({ ok: false, reason: "no-cloud" })
  const settings = getSettings()
  if (typeof wx.cloud.callFunction !== "function") return Promise.resolve({ ok: false, reason: "no-call-function" })
  return wx.cloud.callFunction({
    name: "send-reminders",
    data: {
      action: "register",
      tomorrowTemplateId: settings.tomorrowTemplateId,
      renewalTemplateId: settings.renewalTemplateId,
      classReminderTemplateId: settings.classReminderTemplateId,
      classReminderEnabled: settings.classReminderEnabled
    }
  }).then(function (res) {
    return { ok: true, result: res.result }
  }).catch(function () {
    return { ok: false, reason: "register-failed" }
  })
}

module.exports = {
  SYNC_COLLECTIONS: SYNC_COLLECTIONS,
  configureEnvironment: configureEnvironment,
  initCloud: initCloud,
  getCloudStatus: getCloudStatus,
  syncAll: syncAll,
  mergeRecords: mergeRecords,
  registerSubscribe: registerSubscribe
}

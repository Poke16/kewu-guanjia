function showToast(options) {
  const pages = getCurrentPages()
  const page = pages[pages.length - 1]
  if (!page || typeof page.selectComponent !== "function") {
    throw new Error("TDesign toast requires an active page")
  }
  const toast = page.selectComponent("#t-toast")
  if (!toast || typeof toast.show !== "function") {
    throw new Error("TDesign toast component is not registered on the active page")
  }
  const config = {
    message: options.title,
    duration: options.duration === undefined ? 1500 : options.duration
  }
  if (options.icon === "success" || options.icon === undefined) config.theme = "success"
  else if (options.icon === "loading") config.theme = "loading"
  else if (options.icon !== "none") config.icon = options.icon
  toast.show(config)
}

module.exports = showToast

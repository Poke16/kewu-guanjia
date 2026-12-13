function pad2(number) {
  return String(number).padStart(2, '0')
}

function toHHmm(value) {
  if (Array.isArray(value)) {
    if (value.length < 2) return ''
    const hour = Number(value[0])
    const minute = Number(value[1])
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return ''
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return ''
    return pad2(hour) + ':' + pad2(minute)
  }
  if (typeof value !== 'string') return ''
  const match = value.trim().match(/^(\d{1,2}):(\d{1,2})/)
  if (!match) return ''
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return ''
  return pad2(hour) + ':' + pad2(minute)
}

module.exports = { toHHmm }
function openDraft(selectedStudentIds) {
  return Array.isArray(selectedStudentIds) ? selectedStudentIds.slice() : []
}

function toggleDraft(draft, studentId) {
  const list = Array.isArray(draft) ? draft.slice() : []
  const index = list.indexOf(studentId)
  if (index > -1) {
    list.splice(index, 1)
  } else {
    list.push(studentId)
  }
  return list
}

function confirmDraft(draft) {
  if (!Array.isArray(draft) || !draft.length) return null
  return draft.slice()
}

module.exports = { openDraft, toggleDraft, confirmDraft }
const SUBJECT_OPTIONS = ["语文", "数学", "英语", "物理", "化学", "生物", "历史", "地理", "政治", "音乐", "美术", "体育", "其他"]

const SUBJECT_TAGS = {
  语文: ["阅读理解", "作文", "基础知识", "文言文"],
  数学: ["计算", "应用题", "几何", "错题订正"],
  英语: ["单词", "听力", "口语", "阅读"],
  通用: ["预习", "复习", "错题", "拓展"]
}

function getSubjectTags(subject) {
  const tags = SUBJECT_TAGS[subject] || SUBJECT_TAGS.通用
  return tags.slice()
}

module.exports = {
  SUBJECT_OPTIONS: SUBJECT_OPTIONS,
  getSubjectTags: getSubjectTags
}

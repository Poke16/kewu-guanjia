const GENERAL_TEMPLATES = [
  { category: "确认上课", name: "课程确认", content: "您好，{{学生名}}，确认一下{{日期}} {{时间}}的课程安排，期待见面！" },
  { category: "确认上课", name: "明日上课提醒", content: "您好，{{学生名}}，提醒您明天{{时间}}上课，请确认是否正常安排。" },
  { category: "请假回复", name: "请假收到", content: "您好，已收到{{学生名}}{{日期}}的请假信息，后续安排我会再与您沟通。" },
  { category: "续费提醒", name: "课时续费提醒", content: "您好，{{学生名}}的课时即将用完，续费金额为{{金额}}，方便时请告知我。" },
  { category: "催费", name: "温馨缴费提醒", content: "您好，提醒您方便时支付{{学生名}}的课程费用{{金额}}，感谢支持！" },
  { category: "节日问候", name: "节日祝福", content: "祝{{学生名}}和家人节日快乐，假期愉快！" },
  { category: "课后反馈", group: "表现好", name: "专注投入", content: "{{学生名}}今天上课专注投入，能认真参与课堂活动。" },
  { category: "课后反馈", group: "表现好", name: "积极参与", content: "{{学生名}}今天积极参与课堂，主动表达自己的想法。" },
  { category: "课后反馈", group: "一般", name: "基本认真", content: "{{学生名}}今天整体认真，个别地方提醒后能够及时调整。" },
  { category: "课后反馈", group: "需努力", name: "再大胆些", content: "{{学生名}}可以更大胆地表达想法，尝试后会发现自己能做得很好。" },
  { category: "课后反馈", group: "作业", name: "订正错题", content: "请订正今天的错题，并检查每一步的思路。" },
  { category: "课后反馈", group: "作业", name: "预习新课", content: "请提前了解下一次课程内容，并记下想要讨论的问题。" }
]

const SUBJECT_TEMPLATES = {
  语文: [
    { category: "课后反馈", group: "课程内容", name: "阅读理解", content: "今天练习了阅读理解，尝试从文中寻找依据并整理答案。" },
    { category: "课后反馈", group: "课程内容", name: "表达练习", content: "今天进行了表达练习，思路清晰，细节还可以继续补充。" },
    { category: "课后反馈", group: "作业", name: "阅读积累", content: "选择喜欢的文章阅读，记录一个印象深刻的句子和自己的感受。" }
  ],
  数学: [
    { category: "课后反馈", group: "课程内容", name: "计算练习", content: "今天练习了计算，书写清楚，检查步骤还可以更仔细。" },
    { category: "课后反馈", group: "课程内容", name: "应用题", content: "今天练习了应用题，能够提取条件并说明解题思路。" },
    { category: "课后反馈", group: "作业", name: "错题订正", content: "请订正本次课程中的错题，并用自己的话说明解题步骤。" }
  ],
  英语: [
    { category: "课后反馈", group: "课程内容", name: "词汇练习", content: "今天复习了重点词汇，能够结合例句理解和运用。" },
    { category: "课后反馈", group: "课程内容", name: "听说练习", content: "今天进行了听说练习，表达积极，可以继续注意发音细节。" },
    { category: "课后反馈", group: "作业", name: "词汇复习", content: "请复习本次课程的词汇，并尝试用新词造句。" }
  ]
}

function getSubjectTemplates(subject) {
  return SUBJECT_TEMPLATES[subject] ? SUBJECT_TEMPLATES[subject].map(function (item) {
    return Object.assign({}, item)
  }) : []
}

module.exports = {
  GENERAL_TEMPLATES: GENERAL_TEMPLATES,
  getSubjectTemplates: getSubjectTemplates
}

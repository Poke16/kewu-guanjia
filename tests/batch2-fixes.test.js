const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (r) => fs.readFileSync(path.join(ROOT, r), "utf8");
const squash = (s) => s.replace(/\s+/g, " ");
const GUARD = "if (!student) return showToast({ title: '未找到该学生', icon: 'none' })";
const GUARD_NO_ID = "if (!this.data.student.id) return showToast({ title: '未找到该学生', icon: 'none' })";
// 守卫按语义匹配，引号与空白写法不同也认
const GUARD_RE = /if\s*\(\s*!student\s*\)\s*return\s+showToast\(\s*\{\s*title:\s*(['"])未找到该学生\1\s*,\s*icon:\s*(['"])none\2\s*\}\s*\)/;

// 取方法定义开头到写入语句之前的文本，不依赖下一个方法的位置
function textBefore(src, methodName, anchor) {
  const start = src.search(new RegExp("\\n\\s*" + methodName + "\\s*\\([^)]*\\)\\s*\\{"));
  assert.ok(start >= 0, "没找到方法 " + methodName);
  const end = src.indexOf(anchor, start);
  assert.ok(end > start, methodName + " 里没找到写入语句 " + anchor);
  return src.slice(start, end);
}

// 取页面里两个空格缩进的方法体，直到下一个方法开始
function methodBody(src, name) {
  const start = src.search(new RegExp("\\n  " + name + "\\s*\\([^)]*\\)\\s*\\{"));
  assert.ok(start >= 0, "没找到方法 " + name);
  const rest = src.slice(start + 1);
  const next = rest.slice(1).search(/\n  [A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

// 取 CSS 规则体，selector 必须是完整选择器
function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp("(?:^|\\n)\\s*" + escaped + "\\s*\\{([^}]*)\\}"));
  return m ? m[1] : null;
}

// 取规则体里某个属性的值，没有返回 null
function decl(body, prop) {
  const m = body.match(new RegExp("(?:^|[\\s;{])" + prop + "\\s*:\\s*([^;]+)"));
  return m ? m[1].trim() : null;
}

// 找出 wx:if 为指定值的 block 区间
function guardedRanges(wxml, guardText) {
  const ranges = [];
  const stack = [];
  const re = /<block\b[^>]*>|<\/block>/g;
  let m;
  while ((m = re.exec(wxml))) {
    if (m[0] === "</block>") {
      const open = stack.pop();
      if (open && open.guard) ranges.push([open.start, m.index + m[0].length]);
    } else {
      stack.push({ start: m.index, guard: m[0].includes(guardText) });
    }
  }
  return ranges;
}

// ① student-edit
const studentEditJs = read("pages/student-edit/index.js");

test("student-edit: 回填对缺字段兜底，undefined 不会变成字符串", () => {
  const body = squash(methodBody(studentEditJs, "onLoad"));
  for (const field of ["name", "grade", "phone", "address"]) {
    assert.ok(body.includes(field + ": student." + field + " || ''"), field + " 缺少兜底");
  }
  for (const field of ["goal", "totalLessons", "remaining", "price"]) {
    assert.ok(
      body.includes(field + ": student." + field + " == null ? '' : String(student." + field + ")"),
      field + " 缺少 == null 兜底"
    );
    assert.ok(!body.includes(field + ": `${student." + field + "}`"), field + " 还在用模板字符串回填");
  }
});

test("student-edit: save 的 trim 都有兜底", () => {
  const body = squash(methodBody(studentEditJs, "save"));
  for (const field of ["name", "grade", "phone", "address", "totalLessons", "remaining", "price"]) {
    assert.ok(body.includes("(" + field + " || '').trim()"), "缺少 (" + field + " || '').trim()");
  }
  assert.ok(
    !/\b(name|grade|phone|address|totalLessons|remaining|price)\.trim\(\)/.test(body),
    "save 里还有没兜底的 trim"
  );
});

test("student-edit: 编辑分支找不到学生时有守卫", () => {
  const body = squash(methodBody(studentEditJs, "save"));
  assert.ok(
    body.includes("const student = data.students.find((item) => item.id === id) " + GUARD),
    "find 之后没有紧跟 if (!student) 守卫"
  );
});

// ② home wxss
const homeCss = read("pages/home/index.wxss");

test("home: .time 宽度不小于 110rpx 且不换行", () => {
  const body = ruleBody(homeCss, ".time");
  assert.ok(body, "没找到 .time 规则");
  const width = decl(body, "width");
  assert.match(width, /^\d+rpx$/, "width 不是 rpx 数值: " + width);
  assert.ok(parseInt(width, 10) >= 110, ".time 宽度不足 110rpx: " + width);
  assert.equal(decl(body, "white-space"), "nowrap");
});

test("home: .schedule-time 不断行，不换行", () => {
  const body = ruleBody(homeCss, ".schedule-time");
  assert.ok(body, "没找到 .schedule-time 规则");
  assert.equal(decl(body, "word-break"), null, "还有 word-break");
  assert.ok(!/break-all/.test(body), "还有 break-all");
  assert.equal(decl(body, "white-space"), "nowrap");
  assert.equal(decl(body, "flex").replace(/\s+/g, " "), "0 0 auto");
  assert.equal(decl(body, "margin-right"), "20rpx");
});

// ③ students 与 student-detail wxml
const studentsWxml = read("pages/students/index.wxml");
const detailWxml = read("pages/student-detail/index.wxml");
test("students: 学科标签按设置动态显示，学生标签循环保留", () => {
  assert.ok(studentsWxml.includes('wx:if="{{subject}}"'), "缺少学科设置条件");
  assert.ok(studentsWxml.includes('wx:for="{{item.tags}}"'), "tags 循环不见了");
});

test("students: goal 为空时显示目标未设置", () => {
  assert.match(studentsWxml, /wx:else[^>]*>\s*目标未设置\s*</, "else 分支没有目标未设置");
  assert.ok(studentsWxml.includes('wx:elif="{{item.goal}}"'), "没有按 goal 是否有值分支");
  assert.ok(studentsWxml.includes("目标 {{item.goal}} 分"), "有目标时的文案不见了");
});

test("student-detail: 学科信息按设置动态显示，学生标签循环保留", () => {
  assert.ok(detailWxml.includes('wx:if="{{student.subject}}"'), "缺少学科设置条件");
  assert.ok(detailWxml.includes('wx:for="{{student.tags}}"'), "tags 循环不见了");
});

// ④ income wxss
const incomeCss = read("pages/income/index.wxss");

test("income: 图表轴标签都是 24rpx", () => {
  const value = ruleBody(incomeCss, ".chart-value");
  const label = ruleBody(incomeCss, ".chart-label");
  assert.ok(value && label, "没找到 .chart-value 或 .chart-label");
  assert.equal(decl(value, "font-size"), "24rpx");
  assert.equal(decl(value, "min-height"), "30rpx");
  assert.equal(decl(label, "font-size"), "24rpx");
});

// ⑤ records wxss
const recordsCss = read("pages/records/index.wxss");

test("records: 滑动按钮字号 28rpx，宽度不动", () => {
  const body = ruleBody(recordsCss, ".swipe-action");
  assert.ok(body, "没找到 .swipe-action 规则");
  assert.equal(decl(body, "font-size"), "28rpx");
  assert.equal(decl(body, "width"), "176rpx");
});

// ⑥ templates js
const templatesJs = read("pages/templates/index.js");

test("templates: onLoad 的日期有当天兜底，默认选中第一条有日期的记录", () => {
  const body = squash(methodBody(templatesJs, "onLoad"));
  assert.ok(
    body.includes("context.date = selectedSchedule.date || context.date || store.localDate()"),
    "选中记录后的 context.date 没有兜底"
  );
  assert.ok(body.includes("date: date || store.localDate()"), "没有任何选中时 context.date 没有兜底");
  assert.ok(
    body.includes("schedules.findIndex(function (item) { return item.date === date })"),
    "options.date 有值时的精确匹配不见了"
  );
  assert.ok(
    body.includes("schedules.findIndex(function (item) { return !!item.date })"),
    "options.date 为空时没有改为选第一条有日期的记录"
  );
});

test("templates: chooseSchedule 的日期有当天兜底", () => {
  const body = squash(methodBody(templatesJs, "chooseSchedule"));
  assert.ok(body.includes("date: (schedule && schedule.date) || store.localDate()"));
  assert.ok(!body.includes('schedule.date || ""'), "还有旧的空串兜底");
});

// ⑦ student-detail js 与 wxml
const detailJs = read("pages/student-detail/index.js");

test("student-detail: saveRecharge 与 archiveStudent 在写入前有守卫", () => {
  // 取方法开头到写入语句之间的文本，守卫必须出现在这段里
  const recharge = textBefore(detailJs, "saveRecharge", "student.totalLessons += count");
  assert.ok(
    GUARD_RE.test(recharge),
    "saveRecharge 在 student.totalLessons += count 之前没有守卫，该段末尾: " + squash(recharge).slice(-200)
  );
  const archive = textBefore(detailJs, "archiveStudent", "student.status = isArchived");
  assert.ok(
    GUARD_RE.test(archive),
    "archiveStudent 在 student.status = isArchived 之前没有守卫，该段末尾: " + squash(archive).slice(-200)
  );
});

test("student-detail: deleteStudent 与 addScore 在开头有守卫", () => {
  const del = squash(methodBody(detailJs, "deleteStudent"));
  assert.ok(del.includes(GUARD_NO_ID), "deleteStudent 缺少守卫");
  assert.ok(del.indexOf(GUARD_NO_ID) < del.indexOf("dialog.open("), "守卫在打开对话框之后");
  const score = squash(methodBody(detailJs, "addScore"));
  assert.ok(score.includes(GUARD_NO_ID), "addScore 缺少守卫");
  assert.ok(score.indexOf(GUARD_NO_ID) < score.indexOf("const name"), "守卫不在开头");
});

test("student-detail: wxml 有未找到该学生的空态，主内容受 student.id 控制", () => {
  const emptyAt = detailWxml.indexOf('<t-empty wx:if="{{!student.id}}"');
  const heroAt = detailWxml.indexOf('t-class="hero card"');
  assert.ok(emptyAt >= 0, "没有未找到该学生的空态");
  assert.ok(detailWxml.includes('description="未找到该学生"'), "空态文案不对");
  assert.ok(emptyAt < heroAt, "空态必须在 hero 卡之前");

  const ranges = guardedRanges(detailWxml, 'wx:if="{{student.id}}"');
  assert.ok(ranges.length >= 1, "没有 student.id 条件块");
  const inside = (needle) => {
    const at = detailWxml.indexOf(needle);
    assert.ok(at >= 0, "wxml 里没找到 " + needle);
    return ranges.some(([from, to]) => at > from && at < to);
  };
  for (const needle of ['t-class="hero card"', "最近上课", 'class="actions"', 'wx:for="{{scores}}"']) {
    assert.ok(inside(needle), needle + " 应该在条件块里");
  }
  for (const needle of [
    '<t-empty wx:if="{{!student.id}}"',
    'visible="{{showScoreForm}}"',
    'visible="{{showRecharge}}"',
    'visible="{{showFeedback}}"',
    "<canvas",
    "<t-dialog",
    "<t-toast",
  ]) {
    assert.ok(!inside(needle), needle + " 不应该在条件块里");
  }
});

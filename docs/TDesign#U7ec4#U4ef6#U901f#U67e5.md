# TDesign 小程序组件速查

项目使用 TDesign 小程序版 1.18.1。以下是项目常用组件映射；完整组件目录、属性、事件、插槽和示例以本地源码/README 与官方文档为准：

- 本地目录：`miniprogram_npm/tdesign-miniprogram/<组件目录>/`
- 官方文档：`https://tdesign.tencent.com/miniprogram/components/<组件名>`

组件属性或事件不确定时，先阅读对应目录 README、`props.js`、组件逻辑与 WXML；不得凭记忆推断。

| 场景 | 首选组件 | 项目使用口径 |
| --- | --- | --- |
| 按钮 | `t-button` | 主要、次要、文字与危险操作均使用官方按钮。 |
| 卡片与表单分组 | `t-card`、`t-cell-group` | 优先用组件承载卡片与分组，避免手写基础卡片控件。 |
| 表单行 | `t-cell`、`t-cell-group` | 标签单行居左、约 `6em` 统一列宽、值区居右；能点选时优先点选。 |
| 单行输入 | `t-input` | 样式通过官方外部类适配，不重造输入框。 |
| 多行输入 | `t-textarea` | 反馈、模板等多行文本优先使用。 |
| 选择 | `t-picker`、`t-picker-item` | 核对 value 与 change 事件格式；项目 `td-picker` 适配器内部仍使用官方组件。 |
| 日期/时间 | `t-date-time-picker` | 日期与时间选择优先使用官方组件。 |
| 级联 | `t-cascader` | 多级选项优先使用。 |
| 月历 | 手写版（课表页）/t-calendar（其余） | 课表页使用手写月历；其他日期选择场景使用 t-calendar（use-popup=false 平铺、format 标记日期）。 |
| 左滑操作 | `t-swipe-cell` | 操作槽按最宽按钮文案定宽，文字保持单行完整；静止时操作区完全隐藏。 |
| 底部弹层 | `t-popup` | 新增/编辑表单从底部弹出；禁止内嵌页面流与 Drawer 套表单。 |
| 页签 | `t-tabs`、`t-tab-panel` | 外层保留左右安全边距，首尾不得贴边裁切。 |
| 搜索 | `t-search` | 使用官方搜索框，不保留手写同类输入控件。 |
| 确认框 | `t-dialog` | 需用户确认的危险操作优先使用。 |
| 轻提示 | `t-toast`、`t-message` | 按短暂反馈场景选择。 |
| 空状态 | `t-empty` | 空态文字通过组件属性提供。 |
| 开关 | `t-switch` | 用于布尔设置，不手写开关。 |
| 标签 | `t-tag`、`t-check-tag` | 状态展示使用 `t-tag`；可选/多选标签使用 `t-check-tag`。 |
| 单选/多选 | `t-radio`、`t-radio-group`、`t-checkbox`、`t-checkbox-group` | 选择状态使用官方选项组件。 |
| 步进器 | `t-stepper` | 数值增减使用官方组件。 |
| 进度 | `t-progress` | 学生课时等进度展示使用官方组件。 |
| 徽标 | `t-badge` | 数量或状态徽标使用官方组件。 |
| 头像 | `t-avatar` | 人物缩略标识使用官方组件。 |
| 图标 | `t-icon` | 使用官方图标，不用字符或手绘图标替代。 |
| 栅格 | `t-grid`、`t-grid-item` | 首页快捷入口等规则栅格使用官方组件。 |
| 步骤 | `t-steps`、`t-step-item` | 流程进度使用官方步骤组件。 |
| 分段选择 | `t-segmented` | 短选项的互斥分段操作优先使用。 |
| 上传 | `t-upload` | 图片/文件上传使用官方组件。 |
| 骨架屏 | `t-skeleton` | 加载占位使用官方组件。 |
| 下拉刷新 | `t-pull-down-refresh` | 页面刷新交互使用官方组件。 |
| 操作菜单 | `t-action-sheet` | 底部选项菜单使用官方组件。 |
| 滑动单元格 | `t-swipe-cell` | 列表行滑动操作统一使用。 |
| 表单 | `t-form` | 需要官方表单校验能力时使用。 |
| 页脚 | `t-footer` | 需要通用页脚时使用。 |

主题色使用 TDesign 默认腾讯蓝 `td-brand-color`（`#0052d9`），页面颜色只使用主题变量并跟随系统明暗切换。原生 tabBar 的颜色通过 `theme.json` 按明暗主题切换，图标使用 `app.json` 中的静态资源路径。

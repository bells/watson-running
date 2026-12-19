export const assistantGuide = {
  path: 'ai-running-assistant',
  heading: 'AI 跑步助手',
  title: 'AI 跑步助手 | 跑步训练、天气与马拉松赛事查询 · Watson Running',
  description:
    '向 RunAgent 咨询跑步训练，查 Watson 的公开跑量、天气和马拉松赛事。',
};

export const assistantExamples = [
  {
    label: '训练知识',
    question: '丹尼尔斯的 T 配速训练有什么用？能给出书籍依据吗？',
  },
  {
    label: '跑量统计',
    question: 'Watson 在 2025 年跑了多少公里？平均配速是多少？',
  },
  {
    label: '跑步天气',
    question: '明天早上在上海跑步，天气如何？需要调整训练强度吗？',
  },
  { label: '赛事日历', question: '下个月中国有哪些全马和半马？' },
  {
    label: '比赛成绩',
    question: '2026 年柏林马拉松女子组前三名是谁？成绩是多少？',
  },
];

export const reviewInfo =
  '在 Classic 主题中，打开支持复盘的跑步记录，结合配速、心率等数据回顾当次训练。';

export const assistantFaq = [
  {
    question: '如何用 AI 跑步助手分析马拉松训练？',
    answer:
      '提问时写清目标距离、每周跑量和最近一次长跑的感受。可以请助手结合跑步书籍解释训练强度，或给出某座城市的开跑时间，参考天气调整计划。',
  },
  {
    question: '训练统计用的是谁的跑步记录？',
    answer:
      '访客查询的是 Watson 已公开的跑步记录。打开“训练统计”，选择日期范围查看跑量和平均配速，切换时间段即可比较训练量。助手不会自动读取你的运动账户。',
  },
  {
    question: '如何核对回答和比赛成绩？',
    answer:
      '有书籍来源时可核对书名和章节，天气建议要看城市和预报时段。比赛成绩仅覆盖已核验的领奖台数据，训练中的个人最佳是估算值。赛事日期、报名状态和最终成绩以主办方公告为准。',
  },
];

export const assistantProjects = [
  {
    name: 'RunAgent',
    url: 'https://github.com/bells/run-agent',
    description: '处理跑步问答、检索书籍与赛事资料，生成训练建议和复盘。',
  },
  {
    name: 'Running MCP Server',
    url: 'https://github.com/bells/running-mcp-server',
    description: '按访问权限只读查询运动数据，为助手提供训练统计。',
  },
];

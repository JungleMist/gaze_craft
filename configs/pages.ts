import type { PageDefinition, PageId } from '../frontend/data/types';
export const pages: Record<PageId, PageDefinition> = {
  event: {
    id: 'event', name: '校园活动', eyebrow: 'CAMPUS / OPEN STUDIO', title: '让想法，被看见。',
    description: '未来校园设计工作坊 · 从一次观察开始，和不同专业的同学一起，把日常灵感变成可体验的设计。',
    facts: [
      { id: 'deadline', label: '报名截止', value: '2026年11月06日 18:00' },
      { id: 'location', label: '活动地点', value: '创意中心 A201' },
      { id: 'date', label: '活动时间', value: '11月14日 · 14:00–17:00' },
    ],
    tasks: [
      { id: 'find_deadline', prompt: '请找到本次工作坊的报名截止日期与时间。', targetAoi: 'deadline', acceptedAnswers: ['2026年11月06日18:00', '2026年11月6日18:00', '2026-11-0618:00', '11月6日18:00', '11月06日18:00'] },
      { id: 'find_location', prompt: '请找到本次工作坊的活动地点。', targetAoi: 'location', acceptedAnswers: ['创意中心A201'] },
    ],
    tokens: { titleSize: 64, gap: 28, heroHeight: 350, informationLayout: 'columns' },
  },
  course: {
    id: 'course', name: '课程信息', eyebrow: 'COURSE CATALOG / FALL 2026', title: '以人为中心的交互设计',
    description: 'HCI 2100 · 理解人的行为，设计有意义的交互。通过观察、原型与评估，探索人与技术之间的连接。',
    facts: [
      { id: 'schedule', label: '上课时间', value: '每周三 14:00–16:00' },
      { id: 'location', label: '授课地点', value: '教学楼 B302' },
      { id: 'credits', label: '课程学分', value: '3 学分 · 项目制' },
    ],
    tasks: [
      { id: 'find_schedule', prompt: '请找到这门课程每周的上课时间。', targetAoi: 'schedule', acceptedAnswers: ['每周三14:00–16:00', '周三14:00-16:00', '星期三14:00-16:00', '每周三14:00-16:00', '周三14:00至16:00'] },
      { id: 'find_location', prompt: '请找到这门课程的授课地点。', targetAoi: 'location', acceptedAnswers: ['教学楼B302'] },
    ],
    tokens: { titleSize: 48, gap: 24, heroHeight: 280, informationLayout: 'stack' },
  },
};
export function isPageId(value: string | undefined): value is PageId { return value === 'event' || value === 'course'; }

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
  exhibition: {
    id: 'exhibition',
    name: '展览购票',
    eyebrow: 'SPECTRUM / PRINT EXHIBITION',
    title: '印色之间',
    description: '版画与套色作品展，周末延长开放。参观前可在票务栏核对入场时段与票价。',
    facts: [
      {
        id: 'last_entry',
        label: '周末最晚入场',
        value: '18:30'
      },
      {
        id: 'student_fare',
        label: '学生票',
        value: '28 元'
      },
      {
        id: 'service_info',
        label: '展厅',
        value: '东馆二层'
      }
    ],
    tasks: [
      {
        id: 'find_last_entry',
        prompt: '周末最晚几点可以入场？',
        targetAoi: 'last_entry',
        acceptedAnswers: [
          '18:30',
          '18点30分',
          '下午6点半'
        ]
      },
      {
        id: 'find_student_fare',
        prompt: '学生票的价格是多少元？',
        targetAoi: 'student_fare',
        acceptedAnswers: [
          '28',
          '28元',
          '人民币28元'
        ]
      }
    ],
    tokens: {
      titleSize: 56,
      gap: 24,
      heroHeight: 320,
      informationLayout: 'columns'
    }
  },
  clinic: {
    id: 'clinic',
    name: '社区诊所导览',
    eyebrow: 'RIVERSIDE / VISITOR DIRECTORY',
    title: '河岸社区诊所',
    description: '访客请先完成登记，再按楼层指引前往服务窗口。各窗口依当日开放时间办理。',
    facts: [
      {
        id: 'registration_floor',
        label: '登记服务台楼层',
        value: '二楼'
      },
      {
        id: 'sat_close',
        label: '周六登记截止',
        value: '11:45'
      },
      {
        id: 'service_info',
        label: '入口',
        value: '南门'
      }
    ],
    tasks: [
      {
        id: 'find_registration_floor',
        prompt: '登记服务台位于几楼？',
        targetAoi: 'registration_floor',
        acceptedAnswers: [
          '二楼',
          '二层',
          '2楼',
          '2层',
          '2F'
        ]
      },
      {
        id: 'find_sat_close',
        prompt: '周六几点截止登记？',
        targetAoi: 'sat_close',
        acceptedAnswers: [
          '11:45',
          '11点45分',
          '上午11:45'
        ]
      }
    ],
    tokens: {
      titleSize: 48,
      gap: 24,
      heroHeight: 240,
      informationLayout: 'stack'
    }
  },
  pickup: {
    id: 'pickup',
    name: '快递自提',
    eyebrow: 'PARCEL DEPOT / COLLECTION',
    title: '北站自提点',
    description: '凭取件通知到站，确认柜区后领取包裹。不同尺寸的包裹分区存放。',
    facts: [
      {
        id: 'bulky_zone',
        label: '大件取件柜区',
        value: 'D 区'
      },
      {
        id: 'storage',
        label: '免费保管时长',
        value: '48 小时'
      },
      {
        id: 'service_info',
        label: '服务时间',
        value: '每日 08:00 至 20:00'
      }
    ],
    tasks: [
      {
        id: 'find_bulky_zone',
        prompt: '大件包裹在哪个柜区领取？',
        targetAoi: 'bulky_zone',
        acceptedAnswers: [
          'D区',
          'D',
          'D柜区'
        ]
      },
      {
        id: 'find_storage',
        prompt: '包裹可免费保管多长时间？',
        targetAoi: 'storage',
        acceptedAnswers: [
          '48小时',
          '48h',
          '两天',
          '2天'
        ]
      }
    ],
    tokens: {
      titleSize: 48,
      gap: 24,
      heroHeight: 280,
      informationLayout: 'columns'
    }
  },
};
export function isPageId(value: unknown): value is PageId { return typeof value === 'string' && Object.hasOwn(pages, value); }

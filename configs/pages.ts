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
    description: '版画与套色作品展。展览分工作日与周末开放，可单独购票参观或另购导览。',
    facts: [
      { id: 'adult_fare', label: '成人门票', value: '68 元' },
      { id: 'student_fare', label: '学生门票', value: '36 元' },
      { id: 'tour_surcharge', label: '导览加购', value: '20 元' },
      { id: 'weekday_last_entry', label: '工作日停止检票', value: '17:20' },
      { id: 'weekend_close', label: '周末闭馆', value: '19:00' },
      { id: 'last_entry', label: '周末停止检票', value: '18:10' },
      { id: 'service_info', label: '展厅', value: '东馆二层' }
    ],
    tasks: [
      {
        id: 'find_last_entry',
        prompt: '你打算周六傍晚去看展，最晚几点还能检票进馆？',
        targetAoi: 'last_entry',
        acceptedAnswers: [
          '18:10',
          '18点10分',
          '傍晚6点10分',
          '下午6点10分',
          '下午6:10'
        ]
      },
      {
        id: 'find_student_fare',
        prompt: '你持有效学生证，只买一张入场门票，需要付多少元？',
        targetAoi: 'student_fare',
        acceptedAnswers: [
          '36',
          '36元',
          '人民币36元'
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
    description: '初次来访和复诊分别在不同窗口办理。请按到访日期确认登记时间与服务楼层。',
    facts: [
      { id: 'followup_floor', label: '复诊报到窗口', value: '一楼' },
      { id: 'billing_floor', label: '缴费窗口', value: '二楼' },
      { id: 'registration_floor', label: '首次登记窗口', value: '三楼' },
      { id: 'sat_close', label: '周六停止登记', value: '11:20' },
      { id: 'sat_building_close', label: '周六楼门关闭', value: '12:00' },
      { id: 'weekday_registration_cutoff', label: '工作日停止登记', value: '16:40' },
      { id: 'service_info', label: '入口', value: '南门' }
    ],
    tasks: [
      {
        id: 'find_registration_floor',
        prompt: '你第一次来这家诊所，想先办登记。应该去几楼？',
        targetAoi: 'registration_floor',
        acceptedAnswers: [
          '三楼',
          '三层',
          '3楼',
          '3层',
          '3F',
          '3',
          '三'
        ]
      },
      {
        id: 'find_sat_close',
        prompt: '你计划周六上午来办登记，最晚几点要到登记窗口？',
        targetAoi: 'sat_close',
        acceptedAnswers: [
          '11:20',
          '11点20分',
          '上午11:20',
          '上午11点20分'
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
    description: '取件通知会注明包裹类别。各类包裹有指定柜区和保管期限，请按通知核对。',
    facts: [
      { id: 'standard_zone', label: '小件柜区', value: 'B 区' },
      { id: 'bulky_zone', label: '大件柜区', value: 'E 区' },
      { id: 'chilled_zone', label: '冷藏柜区', value: 'C 区' },
      { id: 'chilled_storage', label: '冷藏件免费保管', value: '24 小时' },
      { id: 'storage', label: '常温件免费保管', value: '72 小时' },
      { id: 'return_after', label: '常温件超期退回', value: '120 小时后' },
      { id: 'service_info', label: '服务时间', value: '每日 08:00 至 20:00' }
    ],
    tasks: [
      {
        id: 'find_bulky_zone',
        prompt: '你到站取件，通知上的包裹类别标为「大件」。你应前往哪个柜区？',
        targetAoi: 'bulky_zone',
        acceptedAnswers: [
          'E区',
          'E',
          'E柜区'
        ]
      },
      {
        id: 'find_storage',
        prompt: '你的包裹标为「常温件」，暂时不能到站领取。从入站起可以免费放多久？',
        targetAoi: 'storage',
        acceptedAnswers: [
          '72小时',
          '72h',
          '三天',
          '3天'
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

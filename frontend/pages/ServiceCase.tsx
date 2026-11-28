import type { CSSProperties } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { pages } from '../../configs/pages';
import { baseLayout } from '../data/layout';
import type { CaseId, CasePage, LayoutTokens } from '../data/types';
import './serviceCases.css';

const content = {
  exhibition: { name: '序列美术馆', section: '参观动线', rows: [['01', '纸上实验室', '从单色木刻开始参观'], ['02', '叠印长廊', '穿过连廊进入套色展厅'], ['03', '出版物阅览室', '出口处可翻阅展览图录']], facts: '票务与开放时间', action: '收藏参观信息' },
  clinic: { name: '河岸社区服务', section: '到访流程', rows: [['01', '确认办理事项', '沿入口标识进入大厅'], ['02', '前往相应窗口', '携带预约凭证，按窗口叫号办理'], ['03', '办结后离开', '大厅设有电梯和无障碍通道']], facts: '服务窗口与时间', action: '收藏到访指引' },
  pickup: { name: '北站物流服务', section: '到站取件流程', rows: [['01', '准备取件通知', '打开通知，核对站点名称'], ['02', '前往对应柜区', '按通知注明的类别确认取件区域'], ['03', '核验离站', '核对包裹标签后由出口离开']], facts: '取件与保管', action: '收藏取件规则' },
};

type Section = Exclude<CasePage, 'overview'>;
type SectionCopy = { id: Section; title: string; description: string; rows?: [string, string][] };

const sections: Record<CaseId, SectionCopy[]> = {
  exhibition: [
    { id: 'guide', title: '展览与参观路线', description: '看展区分布、楼层动线和馆内设施。', rows: [['东馆', '从序厅出发，经连廊可到主展厅。'], ['休息区', '休息区设在阅览室外，入口处可借阅展览手册。'], ['拍摄说明', '欢迎不使用闪光灯拍照，部分借展作品按现场提示执行。']] },
    { id: 'details', title: '门票与入馆', description: '查询票种、开放日安排与现场检票。' },
    { id: 'policies', title: '导览与团体预约', description: '查询讲解服务、集合地点和预约规则。', rows: [['定时导览', '小组讲解从序厅集合，先讲解版画工具，再进入主展厅。'], ['团体预约', '八人及以上团体可提前登记到访日期和人数。'], ['改期', '请通过原预约渠道修改导览场次。']] },
  ],
  clinic: [
    { id: 'policies', title: '门诊与开放安排', description: '查看楼门开放、门诊安排和预约说明。', rows: [['楼门开放', '周六上午楼门开放至 12:00。各窗口有各自的业务办理时间。'], ['门诊安排', '医生出诊信息以候诊区当天公告为准。'], ['预约调整', '如需改期，可通过原预约渠道调整到访日期。']] },
    { id: 'guide', title: '路线与到访指引', description: '查看入口、路线、电梯与到访准备。', rows: [['入口', '从南门进入大厅，入口设有轮椅通道。'], ['电梯', '无障碍电梯在大厅中庭旁，可通往各服务楼层。'], ['到访准备', '备好预约凭证，到服务窗口按叫号办理。']] },
    { id: 'details', title: '业务窗口', description: '按办理事项查询服务楼层和窗口时间。' },
  ],
  pickup: [
    { id: 'details', title: '包裹分类与保管', description: '按包裹类别查询柜区和保管规则。' },
    { id: 'policies', title: '取件异常与售后', description: '查询取件码失效、超期和包裹破损的处理。', rows: [['取件码失效', '从原通知入口申请刷新，仍不能使用时请联系服务台。'], ['存放超期', '常温件入站 120 小时后安排退回。'], ['外包装破损', '请保留取件通知和外包装标签，由服务台登记。']] },
    { id: 'guide', title: '到站与取件流程', description: '查询站点入口、服务时间和核验步骤。', rows: [['服务时间', '每日 08:00 至 20:00。'], ['到站核对', '核对通知上的站点名称，再根据包裹类别前往相应柜区。'], ['离站核验', '核对包裹标签，从站内标识的出口离开。']] },
  ],
};

export function ServiceCase({ id, layout, studyMode, version, measurement }: { id: CaseId; layout: LayoutTokens; studyMode: boolean; version: string; measurement?: boolean }) {
  const page = pages[id];
  const copy = content[id];
  const [casePage, setCasePage] = useState<CasePage>(measurement ? 'details' : 'overview');
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (!moved.current) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, [casePage]);
  const open = (next: CasePage) => { moved.current = true; setCasePage(next); };
  const selected = sections[id].find(section => section.id === casePage);
  const overview = casePage === 'overview';
  const visibleLayout = overview ? baseLayout(id) : layout;
  const style = { '--page-title': visibleLayout.titleSize + 'px', '--page-gap': visibleLayout.gap + 'px', '--hero-height': visibleLayout.heroHeight + 'px', '--art-scale': visibleLayout.heroArtScale } as CSSProperties;
  const summary = page.facts.find(f => f.id === 'service_info');
  const information = <section className="service-facts"><h2>{copy.facts}</h2>{overview ? <>
    {summary && <dl className="facts case-summary"><div data-attention-id="overview-service-info"><dt>{summary.label}</dt><dd>{summary.value}</dd></div></dl>}
    <nav className="case-directory" aria-label={`${page.name}栏目`}>
      {sections[id].map(section => <button type="button" key={section.id} className="case-entry" onClick={() => open(section.id)} data-case-link={section.id} data-attention-id={`nav-${section.id}`}><strong>{section.title}</strong><span>{section.description}</span></button>)}
    </nav>
  </> : <dl className={`facts facts-${layout.informationLayout} facts-emphasis-${layout.factEmphasis}`}>{page.facts.map(f => <div data-attention-id={f.id} key={f.id}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}</section>;
  const guide = <section className="service-guide"><h2>{copy.section}</h2><ol>{copy.rows.map(([n, title, details]) => <li key={n}><b>{n}</b><div><strong>{title}</strong><p>{details}</p></div></li>)}</ol></section>;
  return <article className={`stimulus service-case ${id}`} data-stimulus data-version={version} data-case-page={casePage} style={style}>
    <header className="service-mast"><strong>{copy.name}</strong><small>虚构研究案例{!studyMode && ' · 自由预览'}</small></header>
    {selected && <nav className="case-breadcrumb" aria-label="栏目位置"><button type="button" onClick={measurement ? undefined : () => open('overview')} data-attention-id="nav-overview" aria-disabled={measurement || undefined}>← {page.name}首页</button><span aria-current="page">{selected.title}</span></nav>}
    {overview || casePage === 'details' ? <>
      <section className="service-hero" data-attention-id={overview ? 'overview-hero' : 'hero'}><div><small>{overview ? page.eyebrow : page.title}</small><h1 ref={heading} tabIndex={-1} data-attention-id={overview ? 'overview-title' : 'title'}>{overview ? page.title : selected?.title}</h1><p>{overview ? page.description : selected?.description}</p></div><div aria-hidden="true" className="service-art"><i/><i/><i/></div></section>
      <div className={`service-body ${visibleLayout.factsPlacement}`}>{information}{guide}</div>
      <footer className="service-foot"><span>仅在本页保存选择</span><button type="button" className="button" data-attention-id={overview ? 'overview-cta' : 'cta'} aria-pressed={saved} onClick={() => setSaved(!saved)}>{saved ? '已收藏 ✓' : copy.action}</button></footer>
    </> : <section className="case-secondary">
      <h1 ref={heading} tabIndex={-1} data-attention-id={`${casePage}-title`}>{selected?.title}</h1>
      <p>{selected?.description}</p>
      <dl>{selected?.rows?.map(([label, value], index) => <div key={label} data-attention-id={`${casePage}-item-${index + 1}`}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>}
  </article>;
}

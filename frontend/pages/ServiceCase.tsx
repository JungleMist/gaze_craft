import type { CSSProperties } from 'react';
import { useState } from 'react';
import { pages } from '../../configs/pages';
import type { CaseId, LayoutTokens } from '../data/types';
import './serviceCases.css';

const content = {
  exhibition: { name: '序列美术馆', section: '参观动线', rows: [['01', '纸上实验室', '从单色木刻开始参观'], ['02', '叠印长廊', '穿过连廊进入套色展厅'], ['03', '出版物阅览室', '出口处可翻阅展览图录']], facts: '票务与开放时间', action: '收藏参观信息' },
  clinic: { name: '河岸社区服务', section: '到访流程', rows: [['01', '确认办理事项', '沿入口标识进入大厅'], ['02', '前往相应窗口', '携带预约凭证，按窗口叫号办理'], ['03', '办结后离开', '大厅设有电梯和无障碍通道']], facts: '服务窗口与时间', action: '收藏到访指引' },
  pickup: { name: '北站物流服务', section: '到站取件流程', rows: [['01', '准备取件通知', '打开通知，核对站点名称'], ['02', '前往对应柜区', '按通知注明的类别确认取件区域'], ['03', '核验离站', '核对包裹标签后由出口离开']], facts: '取件与保管', action: '收藏取件规则' },
};

export function ServiceCase({ id, layout, studyMode, version }: { id: CaseId; layout: LayoutTokens; studyMode: boolean; version: string }) {
  const page = pages[id];
  const copy = content[id];
  const [saved, setSaved] = useState(false);
  const style = { '--page-title': layout.titleSize + 'px', '--page-gap': layout.gap + 'px', '--hero-height': layout.heroHeight + 'px', '--art-scale': layout.heroArtScale } as CSSProperties;
  const facts = <section className="service-facts"><h2>{copy.facts}</h2><dl className={`facts facts-${layout.informationLayout} facts-emphasis-${layout.factEmphasis}`}>{page.facts.map(f => <div data-attention-id={f.id} key={f.id}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl></section>;
  const guide = <section className="service-guide"><h2>{copy.section}</h2><ol>{copy.rows.map(([n, title, details]) => <li key={n}><b>{n}</b><div><strong>{title}</strong><p>{details}</p></div></li>)}</ol></section>;
  return <article className={`stimulus service-case ${id}`} data-stimulus data-version={version} style={style}>
    <header className="service-mast"><strong>{copy.name}</strong><small>虚构研究案例{!studyMode && ' · 自由预览'}</small></header>
    <section className="service-hero" data-attention-id="hero"><div><small>{page.eyebrow}</small><h1 data-attention-id="title">{page.title}</h1><p>{page.description}</p></div><div aria-hidden="true" className="service-art"><i/><i/><i/></div></section>
    <div className={`service-body ${layout.factsPlacement}`}>{facts}{guide}</div>
    <footer className="service-foot"><span>仅在本页保存选择</span><button className="button" data-attention-id="cta" aria-pressed={saved} onClick={() => setSaved(!saved)}>{saved ? '已收藏 ✓' : copy.action}</button></footer>
  </article>;
}

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from '@playwright/test';
import { optimizerConfig } from '../../configs/optimizer';
import { pages } from '../../configs/pages';
import { caseIds, type Member, type CaseId, type Version, type Round } from '../../frontend/data/types';
import { addFrozen, addSession, assign, members, newManifest, versions, type Manifest } from '../../frontend/experiment/protocol';
import { parseSessionJson } from '../../frontend/data/import';
import { sha256, serializeBundle, bundleFilename } from '../../frontend/optimizer/bundle';
import { installFake } from '../../tests/e2e/fixture';
import { run } from '../optimizer/cli';
import { report } from './report';

async function download(tab: Page, button: string, path: string) {
  const event = tab.waitForEvent('download');
  await tab.getByRole('button', { name: button, exact: true }).click();
  await (await event).saveAs(path);
  return readFile(path, 'utf8');
}

async function collect(browser: Browser, url: string, out: string, m: Manifest, id: CaseId, member: Member, round: Round, version: Version) {
  const expected = await assign(m,id,member,round,version);
  const tab = await browser.newPage({ viewport:{width:1366,height:768} });
  tab.setDefaultTimeout(12000);
  console.log('采集',member,id,round,version);
  try {
    await installFake(tab);
    await tab.goto(url + 'experiment');
    await tab.locator('input[type=file]').setInputFiles({ name:'TEST_ONLY_manifest.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(m)) });
    await tab.getByText('导入完成。请导出最新清单。').waitFor();
    await tab.getByLabel('成员', { exact:true }).selectOption(member);
    await tab.getByLabel('案例', { exact:true }).selectOption(id);
    await tab.getByLabel('轮次').selectOption(round);
    if (round === 'retest') await tab.getByLabel('复测版本').selectOption(version);
    await tab.getByRole('button',{name:'进入知情同意'}).click();
    await tab.getByRole('checkbox').check();
    await tab.clock.install();
    await tab.getByRole('button',{name:'同意并启动摄像头'}).click();
    for (let i=0; i<45; i++) await tab.getByTestId('calibration-target').dispatchEvent('click');
    await tab.getByRole('button',{name:'开始五点验证'}).click();
    for (let i=0; i<5; i++) await tab.clock.runFor(2050);
    await tab.getByRole('button',{name:'进入任务说明'}).click();
    for (let i=0; i<2; i++) {
      await tab.getByRole('button',{name:'开始任务',exact:true}).click();
      const stimulus = tab.locator('[data-stimulus]');
      assert.equal(await stimulus.getAttribute('data-version'),version);
      assert.equal(await stimulus.getAttribute('data-case-page'), 'overview');
      if (member === 'M1' && i === 0) {
        await stimulus.locator('[data-case-link="guide"]').click();
        await tab.clock.runFor(200);
        await stimulus.locator('[data-attention-id="nav-overview"]').click();
        await tab.clock.runFor(200);
      }
      await stimulus.locator('[data-case-link="details"]').click();
      assert.equal(await stimulus.getAttribute('data-case-page'), 'details');
      assert.equal(await stimulus.evaluate(el => (el as HTMLElement).style.getPropertyValue('--page-title')), expected.tokens.titleSize + 'px');
      await tab.clock.runFor(800);
      const prompt = await tab.locator('.task-bar strong').innerText();
      const task = pages[id].tasks.find(t => t.prompt === prompt)!;
      await tab.locator('#task-answer').fill(member === 'M1' ? '演练错误答案' : task.acceptedAnswers[0]);
      await tab.getByRole('button',{name:'提交答案'}).click();
    }
    for (const key of ['ease','clarity','distraction','satisfaction']) await tab.locator(`input[name=${key}][value="4"]`).check();
    await tab.getByLabel('哪里让你难以找到信息？（选填）').fill('TEST ONLY：脚本反馈');
    await tab.getByRole('button',{name:'完成并查看数据 →'}).click();
    const file = `TEST_ONLY_${member}_${id}_${round}_${version}.json`;
    const text = await download(tab,'下载 JSON',join(out,file));
    const session = parseSessionJson(text);
    assert.equal(session.version_sha256,expected.version_sha256);
    assert.equal(session.tasks.length,2);
    for (const task of session.tasks) {
      const visits = session.events.filter(event => event.type === 'case-page' && event.attempt_id === task.attempt_id).map(event => event.detail.to);
      assert.deepEqual(visits, member === 'M1' && task.order === 1 ? ['overview', 'guide', 'overview', 'details'] : ['overview', 'details']);
      assert.ok(session.aoi_snapshots.some(snapshot => snapshot.attempt_id === task.attempt_id && snapshot.case_page === 'details' && snapshot.elements.some(element => element.id === task.target_aoi)));
    }
    return await addSession(m,session,file,await sha256(text));
  } catch (error) {
    console.error('采集停止',tab.url(),(await tab.locator('body').innerText()).slice(-1200));
    throw error;
  } finally { await tab.close(); }
}

export async function rehearse(url: string, root = 'optimizer-runs/rehearsals') {
  const out = resolve(root, new Date().toISOString().replace(/[:.]/g,'-'));
  await mkdir(out,{recursive:true});
  const browser = await chromium.launch({channel:'chrome'});
  let m = await newManifest(true);
  const manifestFile = join(out,'TEST_ONLY_manifest.json');
  const save = () => writeFile(manifestFile,JSON.stringify(m,null,2));
  console.log('TEST ONLY 演练目录',out);
  try {
    for (const version of ['A','B'] as const) {
      for (const id of caseIds) {
        const round = version === 'A' ? 'A0' : 'B0';
        for (const member of members) { m = await collect(browser,url,out,m,id,member,round,version); await save(); }
        const sessions = m.sessions.filter(r => r.round === round && r.page_id === id).map(r => join(out,r.file));
        const parent = version === 'B' ? join(out,`TEST_ONLY_${id}_B_tokens.json`) : undefined;
        const dir = join(out,id,round);
        // Exercise search, constraints and real inference with a bounded smoke-test budget.
        const config = { ...optimizerConfig, search:{...optimizerConfig.search,max_candidates:4} };
        const bundle = await run({ page:id,sessions,parent,out:dir,baseUrl:url,allowTestOnly:true,feedback:null,model:null,model1s:null },config);
        assert.ok(bundle.base.feasible, JSON.stringify(bundle.base.constraints.filter(c => c.hard && !c.passed)));
        assert.ok(bundle.top.length,'没有可行的演练候选');
        assert.ok(bundle.base.predicted?.source === 'model' && bundle.base.predicted.values.some(x => x>0));
        const tab = await browser.newPage();
        try {
          await tab.goto(url+'optimizer');
          await tab.getByLabel('候选 JSON').setInputFiles(join(dir,bundleFilename(bundle)));
          await tab.getByLabel('理由（采纳与拒绝必填）').fill('TEST ONLY：验证采纳第一项可行候选及版本继承');
          await tab.getByRole('button',{name:'采纳当前候选'}).click();
          const next = version === 'A' ? 'B' : 'C';
          const text = await download(tab,`冻结为版本 ${next} 并下载`,join(out,`TEST_ONLY_${id}_${next}_tokens.json`));
          const frozen = JSON.parse(text);
          assert.equal(frozen.bundle_sha256,await sha256(serializeBundle(bundle)));
          m = await addFrozen(m,frozen); await save();
        } finally { await tab.close(); }
      }
    }
    for (let period=0; period<3; period++) for (const [i,member] of members.entries()) for (let position=0; position<caseIds.length; position++) {
      const j = (position+i+period)%caseIds.length;
      const id = caseIds[j];
      m = await collect(browser,url,out,m,id,member,'retest',versions[(i+j+period)%3]); await save();
    }
    assert.equal(m.sessions.length,45);
    await report(manifestFile);
  } finally { await browser.close(); }
}

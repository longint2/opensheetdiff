// Optional integration test. Run from the repository root with Chrome and playwright-core.
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function check(browser, width, dir) {
  const page = await browser.newPage({ viewport:{width,height:900}, locale:'en-US' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', err=>errors.push(err.message));
  page.on('request', req=>{ if (/^https?:/.test(req.url())) errors.push(req.url()); });
  const set = async (i,file)=>{
    await page.setInputFiles('#input'+i,file);
    await page.waitForFunction(i=>
      !document.querySelectorAll('.file small')[i].textContent.includes('Reading'),i);
  };
  const download = async id=>{
    const [d] = await Promise.all([page.waitForEvent('download'),page.click(id)]);
    const file = path.join(dir,d.suggestedFilename());
    await d.saveAs(file);
    return file;
  };
  await page.goto(pathToFileURL(path.resolve('OpenSheetDiff.html')).href);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await page.locator('.entry.changed').count(),3);
  const sample = JSON.parse(fs.readFileSync(await download('#summary')));
  assert.deepEqual(sample.counts,{added:2,removed:1,changed:3,unchanged:4,cells:4});
  await page.click('#ignored summary');
  assert(await page.locator('#ignored input').nth(0).isDisabled());
  assert(await page.locator('#ignored input').nth(2).isDisabled());
  await page.locator('#ignored input').nth(3).check();
  assert(!await page.isVisible('#results'));
  await page.click('#compare');
  assert.equal(await page.locator('.entry.changed').count(),2);
  for (const i of [0,1]) await set(i,'test/cases/09-ignored/'+(i?'after':'before')+'.csv');
  await page.click('#compare');
  assert.match(await page.innerText('#status'),/Column names differ/);
  await page.click('#ignored summary');
  assert.match(await page.innerText('#ignored'),/A only/);
  for (const i of [2,3]) await page.locator('#ignored input').nth(i).check();
  await page.click('#compare');
  assert.match(await page.innerText('#status'),/updated_at/);
  const details = fs.readFileSync(await download('#export'),'utf8');
  assert.doesNotMatch(details,/hidden-|2026-12/);
  assert.equal(JSON.parse(details).counts.cells,1);
  const saved = await download('#saveHtml');
  assert.doesNotMatch(fs.readFileSync(saved,'utf8'),/hidden-|2026-12/);
  await page.goto(pathToFileURL(saved).href);
  assert.match(await page.innerText('#status'),/internal/);
  assert.equal(await page.locator('.entry.changed').count(),1);
  await page.goto(pathToFileURL(path.resolve('OpenSheetDiff.html')).href);
  for (const i of [0,1]) await set(i,'test/cases/10-mapped/'+(i?'after':'before')+'.csv');
  const pair = async (left,right)=>{
    await page.locator('#mapping select').first().selectOption(left);
    await page.locator('#mapping select').last().selectOption(right);
    await page.click('#mapping .picker button');
  };
  await pair('order_id','订单号');
  await pair('amount','总额');
  assert.equal(await page.locator('#mapping .pair').count(),2);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.match(await page.innerText('#keys summary'),/order_id/);
  await page.click('#numbers summary');
  await page.locator('#numbers input').nth(1).check();
  await page.click('#compare');
  assert.equal(await page.locator('.entry.changed').count(),1);
  assert.match(await page.innerText('#status'),/订单号/);
  const pairedReport = await download('#saveHtml');
  await page.locator('#mapping .pair button').last().click();
  assert(!await page.isVisible('#results'));
  await page.click('#compare');
  assert.match(await page.innerText('#status'),/Column names differ/);
  await page.goto(pathToFileURL(pairedReport).href);
  await page.click('#language');
  assert.match(await page.innerText('#status'),/总额/);
  assert.match(await page.innerText('.entry.changed'),/20.01/);
  await page.goto(pathToFileURL(path.resolve('OpenSheetDiff.html')).href);
  await set(0,'test/inline.xlsx');
  await set(1,'test/shared.xlsx');
  await page.click('#compare');
  assert.equal(await page.locator('.entry.changed').count(),1);
  assert.equal(await page.innerText('.entry.changed .key'),'9007199254740993');
  const sheet = page.locator('.source select').first();
  await sheet.selectOption('1');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('B2'));
  assert(!await page.isVisible('#results'));
  await sheet.selectOption('2');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Merged'));
  await page.click('#demo');
  await page.click('#keys summary');
  await page.locator('#keys input').nth(1).check();
  await page.click('#compare');
  assert.equal(await page.locator('.entry.changed').count(),3);
  const tag = '</script><img src=x onerror=alert(1)>';
  for (let i=0;i<2;i++) {
    const body = ['id,note','0,unchanged-marker',
      ...Array.from({length:95},(_,j)=>(j+1)+','+(i?'old':tag))].join('\n');
    await set(i,{name:'private-source-'+i+'.csv',mimeType:'text/csv',buffer:Buffer.from(body)});
  }
  await page.click('#compare');
  await page.click('#next');
  assert.equal(await page.innerText('#page'),'2 / 4');
  await page.fill('#query','95');
  const report = await download('#saveHtml');
  const content = fs.readFileSync(report,'utf8');
  for(const s of ['private-source','unchanged-marker',tag]) assert(!content.includes(s));
  await page.goto(pathToFileURL(report).href);
  assert.equal(await page.locator('.entry.changed').count(),25);
  assert((await page.locator('.entry.changed').first().innerText()).includes(tag));
  assert.equal(await page.locator('img').count(),0);
  await page.click('#language');
  assert.equal(await page.innerText('#title'),'表格对账报告');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',width);
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'sheet-test-'));
  try {
    for (const w of [1200,800,390,320]) await check(browser,w,tmp);
  } finally {
    await browser.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});

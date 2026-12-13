'use strict';
const $ = id=>document.getElementById(id);
const add = (parent, tag, text='', cls='')=>{
  const element = document.createElement(tag);
  element.className = cls;
  element.textContent = text;
  parent.appendChild(element);
  return element;
};
let zh = navigator.language.startsWith('zh');
const t = (en,cn)=>zh ? cn : en;
const state = {files:[null,null],demo:false,result:null,error:null,keys:[],numbers:[],ignored:[],mapping:[],manualKey:false,filter:'all',page:0};
const snapshot = JSON.parse($('snapshot').textContent);
// Capture the empty template before file names, fields or results reach the DOM.
const template = snapshot ? null : document.documentElement.cloneNode(true);
const groups = ['keys','numbers','ignored'];
const statusName = key=>({
  added:t('Added','新增'),removed:t('Removed','删除'),changed:t('Changed','修改'),
  unchanged:t('Unchanged','未变'),all:t('All changes','全部差异')
})[key];
const fmt = n=>n.toLocaleString('en-US');
const sideName = i=>i===0 ? 'A' : 'B';
const values = v=>v==='' ? t('(empty)','（空值）') : v.trim()!==v ? JSON.stringify(v) : v;

function explain(error) {
  const c = error.context || {};
  const prefix = c.side ? (c.side==='before'?'A':'B')+' · ' : '';
  const messages = {
    duplicateHeader:t('Duplicate header “'+c.name+'” in columns '+c.first+' and '+c.second+'. Rename one column in both files.',
      '第 '+c.first+'、'+c.second+' 列都叫“'+c.name+'”。请在两份表中为它们设置不同的列名。'),
    duplicateKey:t('Rows '+c.first+' and '+c.second+' have the same key. Add another key column.',
      '第 '+c.first+'、'+c.second+' 行的主键重复。请增加一个主键列，或核对原表。'),
    emptyKey:t('Missing key in row '+c.line+', column '+c.column+'.','第 '+c.line+' 行的主键列“'+c.column+'”为空。'),
    decimal:t('Expected a plain decimal in row '+c.line+', column '+c.column+'.','第 '+c.line+' 行“'+c.column+'”不是普通十进制数，请核对或取消该列的金额比较。'),
    mapping:t('Pair each unmatched column only once.','请将列名不同的列一一对应，同一列只能配对一次。'),
    schema:t('Column names differ. Pair renamed columns or ignore extra columns.','列名不一致，请配对改名的列或忽略额外列。')+'  A '+JSON.stringify(c.onlyBefore)+'  B '+JSON.stringify(c.onlyAfter),
    selection:t('Choose at least one key. Key, decimal and ignored columns must be distinct.','请至少选择一列主键，主键、金额列和忽略列不能重叠。'),
    noHeader:t('Column '+c.column+' has no header.','第 '+c.column+' 列没有列名。'),
    empty:t('No header row found.','未找到表头。'),
    width:t('Row '+c.line+' has '+c.actual+' fields. Expected '+c.expected+'.','第 '+c.line+' 行有 '+c.actual+' 列，表头有 '+c.expected+' 列。'),
    csv:t('Invalid quoting or character at line '+c.line+'.','第 '+c.line+' 行的引号或字符格式有误。'),
    formula:t('Formula at '+c.cell+'. Export values first.',c.cell+' 包含公式，请先导出为纯值。'),
    merged:t('Merged cells detected. Unmerge them and fill the keys.','发现合并单元格，请先取消合并并补齐主键。'),
    cell:t('Unsupported cell or Excel error at '+c.cell+'.',c.cell+' 有错误或不支持的单元格类型。'),
    utf8:t('Save the file as UTF-8 CSV or TSV.','请另存为 UTF-8 编码的 CSV 或 TSV。'),
    format:t('Choose a .csv, .tsv or .xlsx file.','请选择 .csv、.tsv 或 .xlsx 文件。'),
    size:t('File exceeds a size or table limit. Split it into smaller tables.','文件或表格超过限制，请拆分后再比较。'),
    browser:t('Use a recent Chrome, Edge or Firefox browser.','请使用新版 Chrome、Edge 或 Firefox。'),
    workbook:t('Cannot read this workbook. Try an unencrypted .xlsx or UTF-8 CSV.','无法读取此工作簿，请使用未加密的标准 .xlsx 文件或 UTF-8 CSV。')
  };
  return prefix+(messages[error.code] || messages.workbook);
}
function invalidate() {
  state.result = null;
  state.error = null;
  state.filter = 'all';
  state.page = 0;
  $('query').value = '';
}
function loadDemo() {
  invalidate();
  state.demo = true;
  state.keys = ['order_id'];
  state.numbers = ['amount'];
  state.ignored = [];
  state.mapping = [];
  state.manualKey = false;
  const header='order_id,region,amount,status\n';
  const records = [
    ['SO-1048,Tokyo,148.00,Paid','SO-1049,London,99.50,Paid','SO-1050,Paris,160.00,Pending',
     'SO-1051,Beijing,328.00,Paid','SO-1052,Singapore,58.90,Pending','SO-1053,Tokyo,149.00,Paid',
     'SO-1054,Paris,221.00,Paid','SO-1055,London,124.00,Paid'],
    ['SO-1051,Beijing,328,Paid','SO-1048,Tokyo,184.00,Paid','SO-1049,London,99.50,Paid',
     'SO-1050,Paris,160.00,Paid','SO-1052,Singapore,59.90,Paid','SO-1054,Paris,221.00,Paid',
     'SO-1055,London,124.00,Paid','SO-1056,Seoul,79.90,Pending','SO-1057,Paris,320.00,Paid']
  ];
  state.files = records.map((rows,i)=>({name:i?'orders-new.csv':'orders-old.csv',
    table:SheetDiff.csv(header+rows.join('\n'))}));
  compare();
}
function clearFiles() {
  invalidate();
  state.files = [null,null];
  state.keys = [];
  state.numbers = [];
  state.ignored = [];
  state.mapping = [];
  state.manualKey = false;
  state.demo = false;
}
function aligned() {
  const [a,b] = state.files.map(x=>x?.table);
  return a && b ? [a,SheetDiff.align(a,b,state.mapping)] : [a,b];
}
function suggestKey() {
  const [a,b] = aligned();
  const names = a && b ? a.headers.filter(h=>b.index.has(h) &&
    !state.numbers.includes(h) && !state.ignored.includes(h)) : [];
  const liked = names.find(h=>/^(order_?id|id|订单号|编号)$/i.test(h));
  state.keys = names.length ? [liked || names[0]] : [];
}
function defaults() {
  state.numbers = [];
  state.ignored = [];
  state.mapping = [];
  state.manualKey = false;
  suggestKey();
}
async function readFile(file,i,sheetIndex=0,book=null) {
  if (!file) return;
  if (state.demo) clearFiles();
  invalidate();
  const item = {name:file.name,file,book,sheetIndex,busy:true};
  state.files[i] = item;
  defaults();
  render();
  try {
    if (file.size>SheetDiff.maxBytes) SheetDiff.fail('size');
    if (/\.xlsx$/i.test(file.name)) {
      item.book = book || await ExcelReader.open(await file.arrayBuffer());
      item.table = await item.book.read(sheetIndex);
    } else if (/\.(csv|tsv)$/i.test(file.name)) {
      const source = SheetDiff.utf8(new Uint8Array(await file.arrayBuffer()));
      item.table = SheetDiff.csv(source,/\.tsv$/i.test(file.name)?'\t':',');
    } else SheetDiff.fail('format');
  } catch (error) {
    item.error = error;
  }
  if (state.files[i] !== item) return;
  item.busy = false;
  defaults();
  render();
}
function source(item,i) {
  const box = add($('sources'),'div','','source');
  const info = add(box,'div','','file');
  add(info,'i',sideName(i));
  const label = add(info,'div');
  const name = item?.name || (i===0 ? t('Original file','原始文件') : t('Updated file','更新文件'));
  add(label,'b',name).title = name;
  const hint = item?.busy ? t('Reading…','读取中…') : item?.error ? t('Needs attention','需处理') :
    item?.table ? fmt(item.table.rows.length)+t(' rows · ',' 行 · ')+item.table.headers.length+t(' columns',' 列') :
    t('Drop CSV, TSV or XLSX here','拖入 CSV、TSV 或 XLSX');
  add(label,'small',hint);
  const pick = add(box,'input');
  pick.type='file'; pick.hidden=true; pick.accept='.csv,.tsv,.xlsx'; pick.id='input'+i;
  pick.onchange = ()=>readFile(pick.files[0],i);
  const button = add(box,'button',item?t('Replace','替换文件'):t('Select file','选择文件'));
  button.setAttribute('aria-label',button.textContent+' '+sideName(i));
  button.onclick = ()=>pick.click();
  box.ondragover = e=>{e.preventDefault();box.classList.add('over');};
  box.ondragleave = ()=>box.classList.remove('over');
  box.ondrop = e=>{e.preventDefault();box.classList.remove('over');readFile(e.dataTransfer.files[0],i);};
  if (item?.book) {
    const sel = add(box,'select');
    sel.setAttribute('aria-label',t('Worksheet ','工作表 ')+sideName(i));
    item.book.names.forEach((s,n)=>sel.add(new Option(s,n)));
    sel.value = item.sheetIndex;
    sel.onchange = ()=>readFile(item.file,i,+sel.value,item.book);
  }
}
function captions() {
  for (const key of groups) {
    const prefix = key==='keys' ? t('Match by','主键') : key==='numbers' ? t('Exact decimals','金额列') : t('Ignore columns','忽略列');
    const summary = $(key).querySelector('summary');
    summary.textContent = prefix+'  ·  '+(state[key].join(', ') || t('None','未选择'));
    summary.title = summary.textContent;
  }
}
function columnPairs(a,b) {
  const box = $('mapping');
  box.replaceChildren();
  const left = a && b ? a.headers.filter(h=>!b.index.has(h)) : [];
  const right = a && b ? b.headers.filter(h=>!a.index.has(h)) : [];
  box.hidden = !(left.length && right.length) && !state.mapping.length;
  if (box.hidden) return;
  add(box,'b',t('Pair renamed columns','配对改名的列'));
  add(box,'p',t('Match A with B. Rules and reports use the name from A. Clear exclusions before pairing.',
    '将 A 表和 B 表中的同一字段配对。规则和报告使用 A 表列名。请先解除相关列的忽略设置。'));
  function update() {
    invalidate();
    if (!state.manualKey) suggestKey();
    options();
    results();
  }
  if (left.length && right.length) {
    const picker = add(box,'div','','row picker');
    const selects = [left,right].map((names,i)=>{
      const select = add(picker,'select');
      const caption = sideName(i)+t(' · Select column',' · 选择列');
      select.setAttribute('aria-label',caption);
      select.add(new Option(caption,''));
      for (const name of names) {
        const option = new Option(sideName(i)+' · '+name,name);
        option.disabled = state.ignored.includes(name);
        select.add(option);
      }
      return select;
    });
    const button = add(picker,'button',t('Pair columns','添加配对'));
    button.disabled = true;
    for (const select of selects) select.onchange = ()=>{
      button.disabled = !selects.every(s=>s.value);
    };
    button.onclick = ()=>{
      state.mapping.push(selects.map(s=>s.value));
      update();
    };
  }
  if (!state.mapping.length) return;
  const pairs = add(box,'div','','row');
  for (const pair of state.mapping) {
    const chip = add(pairs,'div','','pair');
    add(chip,'span',pair.join(' ↔ '));
    const remove = add(chip,'button','×');
    remove.setAttribute('aria-label',t('Unpair ','解除配对 ')+pair.join(' ↔ '));
    remove.disabled = state.ignored.includes(pair[0]);
    remove.onclick = ()=>{
      state.mapping = state.mapping.filter(p=>p!==pair);
      for (const group of ['keys','numbers']) state[group] = state[group].filter(h=>h!==pair[0]);
      update();
    };
  }
}
function options() {
  const [a,b] = aligned();
  const common = a && b ? a.headers.filter(h=>b.index.has(h)) : [];
  columnPairs(a,b);
  const all = a && b ? [...new Set([...a.headers,...b.headers])] : [];
  const boxes = {};
  function sync() {
    for (const group of groups) for (const [name,check] of boxes[group]) {
      check.checked = state[group].includes(name);
      check.disabled = group==='ignored'
        ? state.keys.includes(name) || state.numbers.includes(name)
        : state.ignored.includes(name);
    }
  }
  for (const key of groups) {
    const names = key==='ignored' ? all : common;
    boxes[key] = new Map();
    const details = $(key);
    details.open=false;
    details.classList.toggle('disabled',!names.length);
    const choices = details.querySelector('.choices');
    choices.replaceChildren();
    details.querySelector('summary').onclick = e=>{
      if (!names.length) e.preventDefault();
      for (const other of groups) if (other!==key) $(other).open=false;
    };
    for (const name of names) {
      const label = add(choices,'label');
      const check = add(label,'input');
      check.type='checkbox';
      boxes[key].set(name,check);
      label.append(name);
      if (!a.index.has(name) || !b.index.has(name)) {
        add(label,'small', a.index.has(name) ? t('A only','仅 A') : t('B only','仅 B'));
      }
      check.onchange = ()=>{
        invalidate();
        if (key==='keys') state.manualKey=true;
        if (check.checked) {
          state[key].push(name);
          for (const other of groups) if (other!==key) {
            state[other] = state[other].filter(x=>x!==name);
          }
        } else state[key]=state[key].filter(x=>x!==name);
        if (key==='ignored') columnPairs(a,b);
        sync();
        captions();
        results();
      };
    }
  }
  sync();
  captions();
}
function compare() {
  invalidate();
  try {
    state.result = SheetDiff.compare(state.files[0].table,state.files[1].table,state.keys,state.numbers,state.ignored,state.mapping);
  } catch(error) { state.error = error; }
  render();
}
function results() {
  const result = state.result;
  $('results').hidden = !result;
  const errors = [];
  state.files.forEach((x,i)=>{ if (x?.error) errors.push(sideName(i)+' · '+explain(x.error)); });
  if (state.error) errors.push(explain(state.error));
  const rules = [];
  if (result?.mapping?.length) rules.push(t('Column pairs (A ↔ B) ','列配对（A ↔ B）')+
    result.mapping.map(pair=>pair.map(x=>JSON.stringify(x)).join(' ↔ ')).join(' · '));
  if (result?.ignored?.length) rules.push(t('Excluded from comparison and detail exports: ','以下列的值已从比较和明细导出中排除：')+
    result.ignored.map(x=>JSON.stringify(x)).join(', '));
  $('status').className = errors.length ? 'error' : '';
  $('status').textContent = errors.length ? t('Comparison stopped. ','无法确认是否一致。')+errors.join(' / ') :
    result ? rules.join(' / ') : state.files.every(x=>x?.table) ? t('Review your key and decimal columns, then compare.','请确认主键和金额列，再开始对比。') :
      t('Choose both files to start. Nothing is uploaded.','请分别选择两份文件。数据仅在本机处理。');
  if (!result) {
    $('table').replaceChildren();
    $('totals').replaceChildren();
    return;
  }
  const counts = result.counts;
  $('heading').textContent = (state.demo ? t('Demo · ','示例 · ') : '')+
    (result.changes.length ? t(fmt(result.changes.length)+' rows differ',fmt(result.changes.length)+' 行有差异') : result.ignored?.length ? t('Included columns match','参与对比的列一致') : t('Tables match','两表一致'));
  $('totals').replaceChildren();
  for (const k of ['added','removed','changed','unchanged']) {
    const card = add($('totals'),'div','','card '+k);
    add(card,'small',statusName(k)+(k==='changed'?t(' · '+fmt(counts.cells)+' cells',' · '+fmt(counts.cells)+' 个单元格'):''));
    add(card,'b',fmt(counts[k]));
  }
  $('tabs').replaceChildren();
  for (const key of ['all','changed','added','removed']) {
    const tab = add($('tabs'),'button',statusName(key));
    tab.setAttribute('aria-pressed',key===state.filter);
    tab.onclick = ()=>{state.filter=key;state.page=0;results();};
  }
  rows();
}
function rows() {
  const {result} = state;
  const q = $('query').value.toLowerCase().trim();
  const items = result.changes.filter(x=>(state.filter==='all' || state.filter===x.kind) &&
    (!q || x.key.some(k=>k.toLowerCase().includes(q)) ||
      (x.edits ? x.edits.some(e=>[e.name,e.before,e.after].some(v=>v.toLowerCase().includes(q))) :
        Object.entries(x.values).flat().some(v=>v.toLowerCase().includes(q)))));
  const count = items.length;
  const pages = Math.max(1,Math.ceil(count/25));
  $('count').textContent = fmt(count)+t(' rows',' 条记录');
  $('page').textContent = (state.page+1)+' / '+pages;
  $('prev').disabled = !state.page;
  $('next').disabled = state.page+1>=pages;
  const table = $('table');
  table.replaceChildren();
  if (!count) {
    add(table,'div',result.changes.length?t('No matching changes','没有匹配的差异'):t('No differences for the selected rules.','按照当前规则，未发现差异。'),'empty');
    return;
  }
  const top = add(table,'div','','entry top');
  for (const h of [t('Change','类型'),result.keys.join(' · '),t('Details','变更明细'),t('Row A / B','行号 A / B')]) add(top,'span',h);
  for (const item of items.slice(state.page*25,(state.page+1)*25)) {
    const line = add(table,'div','','entry '+item.kind);
    add(line,'span',statusName(item.kind),'badge');
    add(line,'b',item.key.length===1 ? values(item.key[0]) : JSON.stringify(item.key),'key');
    const details = add(line,'div');
    if (item.edits) for (const edit of item.edits) {
      const pair = add(details,'div','','data');
      add(pair,'small',edit.name);
      add(pair,'span',values(edit.before),'old');
      add(pair,'span','→');
      add(pair,'span',values(edit.after),'new');
    } else {
      const pair = add(details,'div','','data');
      for (const [key,val] of Object.entries(item.values)) {
        if (!result.keys.includes(key)) add(pair,'span',key+'  '+values(val));
      }
      if (!pair.children.length) add(pair,'small',t('Key only','仅有主键'));
    }
    add(line,'small',(item.beforeLine||'—')+' / '+(item.afterLine||'—'));
  }
}
function saveFile(content,type,name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content],{type}));
  link.download = name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function saveHtml() {
  const doc = template.cloneNode(true);
  // Keep untrusted content out of HTML parsing, including closing script tags.
  doc.querySelector('#snapshot').textContent = JSON.stringify({result:state.result,demo:state.demo,zh})
    .replaceAll('<','\\u003c');
  saveFile('<!doctype html>\n'+doc.outerHTML,'text/html','sheet-report.html');
}
function download(summary) {
  const r = state.result;
  const payload = summary ? {status:r.status,counts:r.counts} : r;
  saveFile(JSON.stringify(payload,null,2),'application/json',summary?'sheet-summary.json':'sheet-diff.json');
}
function render() {
  document.documentElement.lang = zh?'zh-CN':'en';
  const copy = {
    saveHtml:t('Save HTML report','导出 HTML 报告'),
    language:t('中文','English'), offline:t('Offline · no upload','离线运行 · 文件不上传'),
    title:t('Compare two tables','表格对账'),demo:t('Load sample','载入示例'),clear:t('Clear','清空'),
    intro:state.demo ? t('Sample orders are loaded. Pick your first file to replace both samples.','当前为虚构订单示例。选择第一份文件后会自动清除两份示例。') :
      t('Match records by key, even if rows or columns moved.','按主键匹配记录，行列顺序变化不影响结果。'),
    compare:t('Compare tables','开始对比'),summary:t('Save counts','导出摘要'),export:t('Save details · JSON','导出明细 · JSON'),
    hint:t('Keys stay as text. Decimal columns ignore trailing zeros. Clear a column’s current role before excluding or restoring it. Excel uses stored values, not display formatting.',
      '主键保留前导零。金额列按十进制精确比较，忽略末尾零。切换忽略状态前请先取消该列原有勾选。Excel 只读取存储值，不比较显示格式。'),
    privacy:t('Counts contain no row data. Details include all differences, even when filtered.','摘要仅含状态与计数。明细包含全部差异和相关原值，不受当前筛选影响。'),
    limits:t('Per file · 12 MiB · 50,000 rows · 512 columns · 500,000 cells','每份文件上限 · 12 MiB · 5 万行 · 512 列 · 50 万个单元格')
  };
  if (snapshot) {
    copy.title = t('Comparison report','表格对账报告');
    copy.intro = t('Match by ','主键 ')+state.result.keys.join(' · ')+t('  /  Decimal columns ','  /  金额列 ')+
      (state.result.numbers.join(' · ')||t('None','无'));
    for (const sel of ['.setup','#demo','#clear','#saveHtml']) document.querySelector(sel).hidden=true;
  }
  for(const [key,value] of Object.entries(copy)) $(key).textContent=value;
  $('query').placeholder=t('Find a key or value','搜索主键、列名或值');
  $('query').setAttribute('aria-label',$('query').placeholder);
  $('prev').setAttribute('aria-label',t('Previous','上一页'));
  $('next').setAttribute('aria-label',t('Next','下一页'));
  if (snapshot) return results();
  $('sources').replaceChildren();
  state.files.forEach(source);
  $('compare').disabled=!state.files.every(x=>x?.table);
  options();
  results();
}
document.addEventListener('click',e=>{
  for (const k of groups) if (!$(k).contains(e.target)) $(k).open=false;
});
document.addEventListener('keydown',e=>{if(e.key==='Escape') for(const k of groups) $(k).open=false;});
for (const event of ['drop','dragover']) document.addEventListener(event,e=>e.preventDefault());
$('language').onclick=()=>{zh=!zh;render();};
$('clear').onclick=()=>{clearFiles();render();};
$('demo').onclick=loadDemo;
$('compare').onclick=compare;
$('prev').onclick=()=>{state.page--;rows();};
$('next').onclick=()=>{state.page++;rows();};
$('query').oninput=()=>{state.page=0;rows();};
$('summary').onclick=()=>download(true);
$('export').onclick=()=>download(false);
$('saveHtml').onclick=saveHtml;
if (snapshot) {
  zh = snapshot.zh;
  state.result = snapshot.result;
  state.demo = snapshot.demo;
  render();
} else loadDemo();

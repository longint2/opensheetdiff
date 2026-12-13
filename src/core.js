// The browser and CLI use exactly the same parser and comparison rules.
const SheetDiff = (() => {
  'use strict';
  const maxBytes = 12 * 1024 * 1024;
  const maxCells = 500000;
  const maxCols = 512;
  const maxRows = 50000;

  class Problem extends Error {
    constructor(code, context = {}) {
      super(code + ' ' + JSON.stringify(context));
      this.code = code;
      this.context = context;
    }
  }
  function fail(code, context) { throw new Problem(code, context); }

  function utf8(bytes) {
    if (bytes.length > maxBytes) fail('size');
    try {
      return new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    } catch { fail('utf8'); }
  }

  // Rows carry physical source line numbers, including multiline CSV records.
  function csv(source, delimiter = ',') {
    const rows = [];
    let line = 1, start = 1, cells = 0;
    let values = [], field = '', quoted = false, ended = false;
    function pushField() {
      if (++cells > maxCells || values.length >= maxCols) fail('size');
      values.push(field);
      field = '';
      ended = false;
    }
    function pushRow() {
      pushField();
      if (rows.length >= maxRows + 1) fail('size');
      rows.push({line:start, values});
      values = [];
    }
    for (let i = source.startsWith('\uFEFF') ? 1 : 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === '\0') fail('csv', {line});
      if (quoted) {
        if (ch === '"') {
          if (source[i+1] === '"') { i++; field += '"'; }
          else { quoted = false; ended = true; }
        } else {
          if (ch === '\n' || (ch === '\r' && source[i+1] !== '\n')) line++;
          field += ch;
        }
      } else if (ch === delimiter) pushField();
      else if (ch === '\n' || ch === '\r') {
        pushRow();
        if (ch === '\r' && source[i+1] === '\n') i++;
        start = ++line;
      } else if (ended) fail('csv', {line});
      else if (ch === '"') {
        if (field) fail('csv', {line});
        quoted = true;
      } else field += ch;
    }
    if (quoted) fail('csv', {line:start});
    if (field || values.length || ended) pushRow();
    return table(rows);
  }

  function table(rows) {
    if (!rows.length || !rows[0].values.length) fail('empty');
    const headers = rows[0].values.map(h => h.trim());
    const index = new Map();
    headers.forEach((h, i) => {
      if (!h) fail('noHeader', {column:i+1});
      if (index.has(h)) fail('duplicateHeader', {name:h, first:index.get(h)+1, second:i+1});
      index.set(h,i);
    });
    for (const row of rows) {
      if (row.values.length !== headers.length)
        fail('width', {line:row.line, expected:headers.length, actual:row.values.length});
    }
    return {headers, index, rows:rows.slice(1)};
  }

  // Normalize plain decimal strings without ever converting a value to Number.
  function decimal(raw, location) {
    if (raw === '') return '';
    if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(raw))
      fail('decimal', location);
    const [integer, fraction = ''] = raw.replace(/^[+-]/,'').split('.');
    const whole = integer.replace(/^0+/,'') || '0';
    let end = fraction.length;
    while (end && fraction[end-1] === '0') end--;
    const negative = raw[0] === '-' && (whole !== '0' || end);
    return (negative ? '-' : '') + whole + '.' + fraction.slice(0,end);
  }

  function prepare(t, keys, numbers, side) {
    const map = new Map();
    for (const row of t.rows) {
      const id = keys.map(column => {
        const value = row.values[t.index.get(column)];
        if (!value.trim()) fail('emptyKey', {side,line:row.line,column});
        return value;
      });
      const token = JSON.stringify(id);
      if (map.has(token))
        fail('duplicateKey', {side, first:map.get(token).line, second:row.line});
      const normalized = numbers.map(column =>
        decimal(row.values[t.index.get(column)], {side,line:row.line,column}));
      map.set(token, {...row,id,normalized});
    }
    return map;
  }

  // Only pair unmatched headers. Keep the original column indexes and row data.
  function align(a,b,mapping) {
    if (!mapping.length) return b;
    const used = new Set(), rename = new Map();
    for (const pair of mapping) {
      if (!Array.isArray(pair) || pair.length !== 2) fail('mapping');
      const [left,right] = pair;
      if (!a.index.has(left) || !b.index.has(right) || b.index.has(left) ||
          a.index.has(right) || used.has(left) || rename.has(right)) fail('mapping');
      used.add(left);
      rename.set(right,left);
    }
    const headers = b.headers.map(h=>rename.get(h) ?? h);
    return {headers,index:new Map(headers.map((h,i)=>[h,i])),rows:b.rows};
  }

  function compare(a,b,keys,numbers=[],ignored=[],mapping=[]) {
    b = align(a,b,mapping);
    const skip = new Set(ignored);
    const selected = [...keys,...numbers,...ignored];
    if (!keys.length || new Set(selected).size !== selected.length ||
        ignored.some(h=>!a.index.has(h) && !b.index.has(h))) fail('selection');
    const onlyBefore = a.headers.filter(h=>!skip.has(h) && !b.index.has(h));
    const onlyAfter = b.headers.filter(h=>!skip.has(h) && !a.index.has(h));
    if (onlyBefore.length || onlyAfter.length) fail('schema', {onlyBefore,onlyAfter});
    if ([...keys,...numbers].some(h=>!a.index.has(h))) fail('selection');
    const visible = a.headers.filter(h=>!skip.has(h));
    const project = (table,row) =>
      Object.fromEntries(visible.map(h=>[h,row.values[table.index.get(h)]]));
    const left = prepare(a,keys,numbers,'before');
    const right = prepare(b,keys,numbers,'after');
    const fields = visible.filter(h=>!keys.includes(h)).map(name=>({
      name, i:a.index.get(name), j:b.index.get(name), d:numbers.indexOf(name)
    }));
    const changes = [];
    const counts = {added:0,removed:0,changed:0,unchanged:0,cells:0};
    for (const [token,old] of left) {
      const next = right.get(token);
      if (!next) {
        counts.removed++;
        changes.push({kind:'removed', key:old.id, beforeLine:old.line,
          values:project(a,old)});
        continue;
      }
      const edits = [];
      for (const {name,i,j,d} of fields) {
        const before = old.values[i], after = next.values[j];
        if (d >= 0 ? old.normalized[d] !== next.normalized[d] : before !== after)
          edits.push({name,before,after});
      }
      if (edits.length) {
        counts.changed++;
        counts.cells += edits.length;
        changes.push({kind:'changed', key:old.id, beforeLine:old.line, afterLine:next.line, edits});
      } else counts.unchanged++;
    }
    for (const [token,next] of right) {
      if (!left.has(token)) {
        counts.added++;
        changes.push({kind:'added', key:next.id, afterLine:next.line,
          values:project(b,next)});
      }
    }
    return {status:changes.length ? 'changed' : 'equal', keys, numbers, ...(ignored.length ? {ignored} : {}),
      ...(mapping.length ? {mapping} : {}), counts, changes};
  }
  return {Problem,fail,utf8,csv,table,align,compare,maxBytes,maxCells,maxRows,maxCols};
})();
if (typeof module !== 'undefined') module.exports = SheetDiff;

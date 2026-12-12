// Read ordinary, unencrypted XLSX packages locally. Never evaluate formulas or
// resolve external relationships. Stored numeric cells remain decimal strings.
const ExcelReader = (() => {
  'use strict';
  const {fail,maxRows,maxCols,maxCells,maxBytes,table} = SheetDiff;
  const crcTable = Uint32Array.from({length:256}, (_,n)=>{
    for (let i=0;i<8;i++) n = n&1 ? 0xedb88320 ^ (n>>>1) : n>>>1;
    return n;
  });
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const b of bytes) crc = crcTable[(crc^b)&255] ^ (crc>>>8);
    return (crc ^ 0xffffffff)>>>0;
  }
  function archive(buffer) {
    if (buffer.byteLength>maxBytes) fail('size');
    const view = new DataView(buffer);
    const u16 = i=>view.getUint16(i,true);
    const u32 = i=>view.getUint32(i,true);
    const decode = bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const entries = new Map();
    let end = view.byteLength-22;
    while (end>=Math.max(0,view.byteLength-65557) && u32(end)!==0x06054b50) end--;
    if (end<0 || u32(end)!==0x06054b50 || end+22+u16(end+20)!==view.byteLength ||
        u16(end+4) || u16(end+6)) fail('workbook');
    let pos = u32(end+16);
    if (u16(end+10)>4096) fail('size');
    for (let i=0;i<u16(end+10);i++) {
      if (u32(pos)!==0x02014b50 || (u16(pos+8)&1)) fail('workbook');
      const name = decode(new Uint8Array(buffer,pos+46,u16(pos+28)));
      if (entries.has(name)) fail('workbook');
      entries.set(name,{method:u16(pos+10), crc:u32(pos+16), packed:u32(pos+20),
        size:u32(pos+24), offset:u32(pos+42)});
      pos += 46+u16(pos+28)+u16(pos+30)+u16(pos+32);
    }
    async function xml(name) {
      const item = entries.get(name);
      if (!item || u32(item.offset)!==0x04034b50) fail('workbook');
      if (item.size > 20*1024*1024) fail('size');
      const start = item.offset+30+u16(item.offset+26)+u16(item.offset+28);
      const input = new Uint8Array(buffer,start,item.packed);
      let bytes = input;
      if (item.method===8) {
        if (!globalThis.DecompressionStream) fail('browser');
        const reader = new Blob([input]).stream()
          .pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        bytes = new Uint8Array(item.size);
        let length = 0;
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          if (length+value.length>item.size) { await reader.cancel(); fail('workbook'); }
          bytes.set(value,length);
          length += value.length;
        }
        if (length!==item.size) fail('workbook');
      } else if (item.method!==0) fail('workbook');
      if (bytes.length!==item.size || crc32(bytes)!==item.crc) fail('workbook');
      const source = decode(bytes);
      if (/<!DOCTYPE|<!ENTITY/i.test(source)) fail('workbook');
      const doc = new DOMParser().parseFromString(source,'application/xml');
      if (doc.getElementsByTagNameNS('*','parsererror').length) fail('workbook');
      return doc;
    }
    return {xml,has:path=>entries.has(path)};
  }

  const tags = (node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
  function content(node) {
    return tags(node,'t').filter(t=>t.parentNode.localName!=='rPh')
      .map(t=>t.textContent).join('').replace(/_x([0-9a-f]{4})_/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
  }
  function sheet(doc, strings) {
    const area = tags(doc,'sheetData')[0];
    if (!area) fail('workbook');
    if (tags(doc,'mergeCell').length) fail('merged');
    const rows = [];
    let width = 0, previous = 0;
    for (const node of tags(area,'row')) {
      const line = Number(node.getAttribute('r'));
      if (!Number.isSafeInteger(line) || line<=previous || line>1048576) fail('workbook');
      previous = line;
      const values = [], seen = new Set();
      for (const c of tags(node,'c')) {
        const ref = c.getAttribute('r') || '';
        const match = /^([A-Z]{1,3})(\d+)$/.exec(ref);
        if (!match || Number(match[2])!==line || seen.has(ref)) fail('workbook');
        seen.add(ref);
        if (tags(c,'f').length) fail('formula',{cell:ref});
        const type = c.getAttribute('t') || 'n';
        let value = tags(c,'v')[0]?.textContent ?? '';
        if (type==='s') {
          if (!/^\d+$/.test(value) || strings[Number(value)]===undefined) fail('workbook');
          value = strings[Number(value)];
        } else if (type==='inlineStr') value = content(c);
        else if (type==='b') {
          if (!['0','1'].includes(value)) fail('workbook');
          value = value==='1' ? 'TRUE' : 'FALSE';
        } else if (!['n','str','d'].includes(type)) fail('cell',{cell:ref});
        if (value==='') continue;
        let column = 0;
        for (const ch of match[1]) column = column*26+ch.charCodeAt(0)-64;
        if (column>maxCols) fail('size');
        values[column-1] = value;
      }
      if (!values.length) continue;
      if (!rows.length) width = values.length;
      if (values.length>width) fail('width',{line,expected:width,actual:values.length});
      if ((rows.length+1)*width>maxCells || rows.length>maxRows) fail('size');
      rows.push({line,values:Array.from({length:width},(_,i)=>values[i]??'')});
    }
    return table(rows);
  }
  async function open(buffer) {
    const zip = archive(buffer);
    const root = await zip.xml('xl/workbook.xml');
    const relations = await zip.xml('xl/_rels/workbook.xml.rels');
    const targets = new Map();
    for (const r of tags(relations,'Relationship')) {
      if (r.getAttribute('TargetMode')==='External' ||
          !r.getAttribute('Type')?.endsWith('/worksheet')) continue;
      const path = r.getAttribute('Target');
      targets.set(r.getAttribute('Id'),path.startsWith('/') ? path.slice(1) : 'xl/'+path);
    }
    const sheets = tags(root,'sheet').map(s=>{
      const id = Array.from(s.attributes).find(a=>a.localName==='id')?.value;
      return {name:s.getAttribute('name'),path:targets.get(id)};
    }).filter(s=>s.path);
    if (!sheets.length) fail('workbook');
    const strings = zip.has('xl/sharedStrings.xml') ?
      tags(await zip.xml('xl/sharedStrings.xml'),'si').map(content) : [];
    return {names:sheets.map(s=>s.name), read:async i=>sheet(await zip.xml(sheets[i].path),strings)};
  }
  return {open};
})();

#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { parseArgs } = require('node:util');
const engine = require('./src/core.js');
const help = [
  'node cli.js before.csv after.csv --key order_id [--map order_id=ID] [--decimal amount] [--ignore updated_at] [--summary]',
  'Repeat --map A=B for renamed columns. Use names from A for aligned fields.',
  'Repeat --key, --decimal or --ignore for multiple columns. Ignored values are omitted from details.',
  'Use UTF-8 .csv or .tsv. Open the offline HTML app for .xlsx.',
  'Exit 0 = equal, 1 = changed, 2 = invalid or ambiguous.'
].join('\n');

function load(file, side) {
  if (!/\.(csv|tsv)$/i.test(file)) engine.fail('format',{side});
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > engine.maxBytes) engine.fail('size',{side});
  try {
    return engine.csv(engine.utf8(fs.readFileSync(file)), /\.tsv$/i.test(file) ? '\t' : ',');
  } catch (error) {
    if (error instanceof engine.Problem) engine.fail(error.code,{side,...error.context});
    throw error;
  }
}

function main() {
  const {values:v,positionals:files} = parseArgs({
    allowPositionals:true,
    options:{
      key:{type:'string',multiple:true},
      decimal:{type:'string',multiple:true},
      map:{type:'string',multiple:true},
      ignore:{type:'string',multiple:true},
      summary:{type:'boolean'}, help:{type:'boolean',short:'h'}
    }
  });
  if (v.help) return console.log(help);
  if (files.length !== 2 || !v.key) engine.fail('usage',{help});
  const mapping = (v.map || []).map(pair=>pair.split('='));
  const result = engine.compare(load(files[0],'before'),load(files[1],'after'),v.key,v.decimal,v.ignore,mapping);
  console.log(JSON.stringify(v.summary ? {status:result.status,counts:result.counts} : result,null,2));
  process.exitCode = result.status === 'changed' ? 1 : 0;
}
try { main(); }
catch (e) {
  const issue = e instanceof engine.Problem ? {code:e.code,...e.context} : {code:e.code||'error',message:e.message};
  console.error(JSON.stringify({status:'ambiguous',issue}));
  process.exitCode = 2;
}

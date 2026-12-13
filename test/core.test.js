'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {spawnSync} = require('node:child_process');
const {csv,compare,utf8} = require('../src/core.js');
const fixtures = require('./cases/cases.json');

for (const [i,fixture] of fixtures.entries()) {
  test(fixture.name,()=>{
    const paths = ['before','after'].map(name=>join(__dirname,'cases',fixture.name,name+'.csv'));
    const args = ['--key',fixture.key];
    if (i===6) args.push('--decimal','amount');
    for (const column of fixture.ignored || []) args.push('--ignore',column);
    const output = spawnSync(process.execPath,[join(__dirname,'../cli.js'),...paths,...args],{encoding:'utf8'});
    assert.equal(output.status,{equal:0,changed:1,ambiguous:2}[fixture.expected]);
    const result = JSON.parse(output.stdout || output.stderr);
    assert.equal(result.status,fixture.expected);
    if (fixture.ignored) {
      assert.deepEqual(result.ignored,fixture.ignored);
      assert.deepEqual(result.counts,{added:1,removed:1,changed:1,unchanged:1,cells:1});
      assert.doesNotMatch(output.stdout,/hidden-|2026-12/);
    }
    if (i===0) assert.deepEqual(result.issue,{code:'duplicateHeader',side:'before',name:'amount',first:2,second:3});
    if (i===1) assert.equal(result.counts.cells,2);
    if (i===3) assert.equal(result.issue.code,'duplicateKey');
    if ([4,5].includes(i)) assert.deepEqual(result.counts,{added:1,removed:1,changed:0,unchanged:0,cells:0});
    if (i===6) assert.equal(result.changes[0].key[0],'b');
    if (i===7) assert.match(result.changes[0].edits[0].after,/lines\nline 3/);
  });
}

test('CSV quoting, embedded CRLF, physical lines, BOM and trailing empty value',()=>{
  const t=csv('\uFEFFid,note\r\n1,"a""b\r\nc"\r\n2,\r\n');
  assert.deepEqual(t.rows,[{line:2,values:['1','a"b\r\nc']},{line:4,values:['2','']}]);
  assert.equal(csv('a\tb\nc\td','\t').rows[0].values[1],'d');
});
test('invalid input fails closed',()=>{
  for(const value of ['', 'a,a ', 'a,', 'a,b\n1', 'a\n"open', 'a\n"x"y', 'a\nna"me'])
    assert.throws(()=>csv(value));
  assert.throws(()=>utf8(Uint8Array.of(255)),{code:'utf8'});
  assert.throws(()=>compare(csv('a'),csv('b'),['a']),{code:'schema'});
  assert.throws(()=>compare(csv('a\n '),csv('a'),['a']),{code:'emptyKey'});
  assert.throws(()=>compare(csv('a'),csv('a'),[]),{code:'selection'});
});
test('composite keys survive separators, column reordering and special field names',()=>{
  const a = csv('id,k,__proto__\na|b,c,x\na,b|c,y');
  const b = csv('k,__proto__,id\nb|c,y,a\nc,x,a|b');
  assert.equal(compare(a,b,['id','k']).status,'equal');
  assert.throws(()=>compare(a,b,['id'],['id']),{code:'selection'});
});
test('amounts keep blanks distinct and reject malformed values even on removed rows',()=>{
  const t=csv('k,n\na,-0\nb,\nc,.10');
  const u=csv('k,n\na,+0.00\nb,0\nc,0.100');
  assert.deepEqual(compare(t,u,['k'],['n']).changes.map(x=>x.key),[['b']]);
  assert.throws(()=>compare(csv('k,n\nx,1e4'),u,['k'],['n']),{code:'decimal'});
});
test('summary contains counts only',()=>{
  const files = ['before','after'].map(k=>join(__dirname,'cases',fixtures[1].name,k+'.csv'));
  const r=spawnSync(process.execPath,[join(__dirname,'../cli.js'),...files,'--key','order_id','--summary']);
  assert.deepEqual(Object.keys(JSON.parse(r.stdout)),['status','counts']);
});

test('explicit exclusions reconcile asymmetric schemas and omit values in both directions',()=>{
  const a=csv('id,old,x,stamp\n1,private,a,m1\n2,private,b,m2');
  const b=csv('stamp,x,id,new\nm3,a,1,private\nm4,c,3,private');
  for (const [l,r] of [[a,b],[b,a]]) {
    assert.throws(()=>compare(l,r,['id'],[],['old']),{code:'schema'});
    const x=compare(l,r,['id'],[],['old','new','stamp']);
    assert.deepEqual(x.counts,{added:1,removed:1,changed:0,unchanged:1,cells:0});
    assert.doesNotMatch(JSON.stringify(x),/private|m[1234]/);
    for (const row of x.changes) assert.deepEqual(Object.keys(row.values).sort(),['id','x']);
  }
});

test('ignore never masks key conflicts or silently accepts typos',()=>{
  const a=csv('id,note\n1,x');
  const b=csv('id,note\n1,y');
  assert.equal(compare(a,b,['id'],[],['note']).status,'equal');
  assert.equal(compare(a,b,['id']).status,'changed');
  for (const ignored of [['id'],['unknown'],['note','note']])
    assert.throws(()=>compare(a,b,['id'],[],ignored),{code:'selection'});
  assert.throws(()=>compare(a,b,['id'],['note'],['note']),{code:'selection'});
  assert.throws(()=>compare(a,csv('id,note\n1,a\n1,b'),['id'],[],['note']),{code:'duplicateKey'});
});

test('map renamed IDs and decimals without changing original tables',()=>{
  const a=csv('id,amt,note\n001,10.0,private-before\n002,20,private-removed');
  const b=csv('total,ID,comment\n10,001,private-after\n12,003,private-added');
  const pairs=[['id','ID'],['amt','total'],['note','comment']];
  const r=compare(a,b,['id'],['amt'],['note'],pairs);
  assert.deepEqual(r.counts,{changed:0,unchanged:1,cells:0,removed:1,added:1});
  assert.deepEqual(r.mapping,pairs);
  assert.deepEqual(r.changes[1].values,{id:'003',amt:'12'});
  assert.doesNotMatch(JSON.stringify(r),/private-/);
  assert.deepEqual(b.headers,['total','ID','comment']);
  assert.throws(()=>compare(a,b,['id']),{code:'schema'});
});

test('column mapping rejects invalid, repeated and conflicting assignments',()=>{
  const a=csv('id,x,y\na,1,2');
  const b=csv('id,X,Y\na,1,2');
  for(const pairs of [[['x','X'],['y','X']], [['x','X'],['x','Y']], [['x','id']],
    [['z','X']], [['x','unknown']], [['id','Y']], [['x','X','Y']]]) {
    assert.throws(()=>compare(a,b,['id'],[],[],pairs),{code:'mapping'});
  }
  assert.throws(()=>compare(a,b,['id'],[],[],[['x','X']]),{code:'schema'});
  assert.throws(()=>compare(csv('id\n1'),csv('ID\n1\n1'),['id'],[],[],[['id','ID']]),{code:'duplicateKey'});
  assert.equal(compare(csv('__proto__\n1'),csv('constructor\n1'),['__proto__'],[],[],
    [['__proto__','constructor']]).status,'equal');
});

test('mapped CLI preserves original row locations and counts-only privacy',()=>{
  const files=['before','after'].map(k=>join(__dirname,'cases','10-mapped',k+'.csv'));
  const run=(...flags)=>spawnSync(process.execPath,[join(__dirname,'../cli.js'),...files,
    '--key','order_id','--decimal','amount','--map','order_id=订单号',...flags],{encoding:'utf8'});
  const r=run('--map','amount=总额');
  assert.equal(r.status,1);
  const out=JSON.parse(r.stdout);
  assert.deepEqual(out.changes[0],{kind:'changed',key:['002'],beforeLine:3,afterLine:2,
    edits:[{name:'amount',before:'20.00',after:'20.01'}]});
  assert.deepEqual(Object.keys(JSON.parse(run('--map','amount=总额','--summary').stdout)),['status','counts']);
  for (const bad of ['amount','amount=总额=金额','amount=金额']) {
    const err=run('--map',bad);
    assert.equal(err.status,2);
    assert.equal(JSON.parse(err.stderr).issue.code,'mapping');
  }
});

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname,'src',file),'utf8');
let html = read('template.html');
for (const [marker,name] of Object.entries({STYLE:'style.css',CORE:'core.js',XLSX:'xlsx.js',APP:'app.js'})) {
  html = html.replace('/*'+marker+'*/',()=>read(name));
}
fs.writeFileSync(path.join(__dirname,'OpenSheetDiff.html'),html);

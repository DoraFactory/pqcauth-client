import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const catalog=JSON.parse(readFileSync(new URL('../../playground/locales/zh-CN.json',import.meta.url)));
const source=readFileSync(new URL('../../playground/i18n.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replaceAll('export function','function')+'\n'+readFileSync(new URL('../src/language.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replaceAll('export const','const').replaceAll('export function','function');
const KEY='ui:language';
function bus(saved={}){
 const listeners=new Set(),writes=[];let failRead=false,failWrite=false,delayRead=false,resolveRead;
 const extension={storage:{local:{async get(k){const snapshot={[k]:saved[k]};if(failRead)throw Error('read failed');if(delayRead)await new Promise(r=>resolveRead=r);return snapshot;},async set(values){if(failWrite)throw Error('write failed');writes.push(values);Object.assign(saved,values);for(const fn of listeners)fn(Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{newValue:v}])),'local');}},onChanged:{addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn)}}};
 return {extension,listeners,writes,saved,failRead(v){failRead=v;},failWrite(v){failWrite=v;},delayRead(v){delayRead=v;},release(){resolveRead();},emit(value,area='local'){for(const fn of listeners)fn({[KEY]:{newValue:value}},area);}};
}
function page(b,{legacy='en',preferred='en',choices=true}={}){
 const labels=[{dataset:{},textContent:'Original backup password'}],placeholder={dataset:{placeholder:'Search name or address'}};
 const buttons=(choices?['en','zh-CN']:[]).map(language=>({dataset:{language},setAttribute(k,v){this[k]=v;}}));
 const nav={dataset:{i18nAriaLabel:'Language'},setAttribute(k,v){this[k]=v;}};
 const nodes=new Map([['language-feedback',{hidden:true,textContent:''}],['message',{textContent:''}]]);
 const doc={documentElement:{lang:'en'},title:'',getElementById:id=>nodes.get(id),querySelectorAll:q=>q==='[data-i18n]'?labels:q==='[data-language]'?buttons:q==='[data-placeholder]'?[placeholder]:q==='[data-i18n-aria-label]'?[nav]:[]};
 const legacyStore={getItem:()=>legacy,setItem(_k,v){legacy=v;}};let renders=0,close;
 const context=vm.createContext({catalog,document:doc,doc,legacyStore,preferred,extension:b.extension,lifecycle:{addEventListener(_e,fn){close=fn;}},onChange(){renders++;}});
 vm.runInContext(source+'\nconst controller=setupSignerLanguage(doc,legacyStore,preferred,onChange,extension,lifecycle);uiText("message","Network fee");',context);
 return {doc,labels,placeholder,nav,buttons,nodes,ready:()=>vm.runInContext('controller.ready',context),choose:language=>buttons.find(b=>b.dataset.language===language).onclick(),close:()=>close(),renders:()=>renders};
}
test('shared language overrides legacy and browser defaults; static, dynamic and placeholder text agree',async()=>{
 const b=bus({[KEY]:'zh-CN'}),p=page(b,{legacy:'en',preferred:'en'});await p.ready();
 assert.equal(p.doc.documentElement.lang,'zh-CN');assert.equal(p.labels[0].textContent,catalog['Original backup password']);assert.equal(p.nodes.get('message').textContent,catalog['Network fee']);assert.equal(p.placeholder.placeholder,catalog['Search name or address']);assert.equal(p.buttons[1]['aria-pressed'],'true');assert.equal(p.nav['aria-label'],catalog.Language);assert.equal(b.writes.length,0);
});
test('a settings change synchronizes all open windows and newly opened pages in both directions',async()=>{
 const b=bus(),pages=[page(b),page(b,{choices:false}),page(b)];await Promise.all(pages.map(p=>p.ready()));
 await pages[0].choose('zh-CN');for(const p of pages)assert.equal(p.doc.documentElement.lang,'zh-CN');
 const reopened=page(b,{legacy:'en'});await reopened.ready();assert.equal(reopened.doc.documentElement.lang,'zh-CN');
 await pages[2].choose('en');for(const p of [...pages,reopened]){assert.equal(p.doc.documentElement.lang,'en');assert.equal(p.nodes.get('message').textContent,'Network fee');}
 assert.deepEqual(b.writes.map(v=>Object.keys(v)),[[KEY],[KEY]]);
});
test('late initial read cannot overwrite a newer language event and invalid/unrelated changes are ignored',async()=>{
 const b=bus({[KEY]:'en'});b.delayRead(true);const p=page(b);b.emit('zh-CN');b.release();await p.ready();assert.equal(p.doc.documentElement.lang,'zh-CN');
 for(const v of ['fr',{},null])b.emit(v);b.emit('en','session');assert.equal(p.doc.documentElement.lang,'zh-CN');
});
test('write failure preserves the shared choice and gives a retry; read failure can recover by selection',async()=>{
 const b=bus({[KEY]:'en'}),p=page(b);await p.ready();b.failWrite(true);await p.choose('zh-CN');assert.equal(p.doc.documentElement.lang,'en');assert.equal(p.nodes.get('language-feedback').hidden,false);assert.equal(p.buttons[0].disabled,false);
 b.failWrite(false);await p.choose('zh-CN');assert.equal(p.doc.documentElement.lang,'zh-CN');assert.equal(p.nodes.get('language-feedback').hidden,true);
 b.failRead(true);const q=page(b);await q.ready();assert.equal(q.nodes.get('language-feedback').hidden,false);await q.choose('zh-CN');assert.equal(q.doc.documentElement.lang,'zh-CN');assert.equal(q.nodes.get('language-feedback').hidden,true);
});
test('closing a page removes its listener and prevents late initialization from repainting it',async()=>{
 const b=bus({[KEY]:'zh-CN'});b.delayRead(true);const p=page(b);assert.equal(b.listeners.size,1);p.close();b.release();await p.ready();assert.equal(b.listeners.size,0);assert.equal(p.doc.documentElement.lang,'en');
});
test('settings owns both choices and approval follows the shared preference', () => {
 for (const name of ['popup','manager','approve']) {
  const html=readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8');
  assert.doesNotMatch(html.split('</header>')[0], /data-language=/);
  assert.match(html, /id="language-feedback"[^>]*role="alert"/);
  if(name==='approve') { assert.doesNotMatch(html,/data-language=/); continue; }
  assert.match(html,/id="screen-settings"[\s\S]*id="open-language-settings"/);
  assert.equal((html.match(/aria-controls="language-dialog"/g)||[]).length,1);
  const dialog=html.match(/<dialog id="language-dialog"[\s\S]*?<\/dialog>/)[0];
  assert.deepEqual([...dialog.matchAll(/data-language="([^"]+)"/g)].map(m=>m[1]), ['en','zh-CN']);
  assert.equal((html.match(/data-language=/g)||[]).length,2);
 }
});
test('all static signer labels and direct dynamic UI messages have Chinese translations',()=>{
 const missing=new Set();const check=s=>{if(s.trim()&&/[A-Za-z]/.test(s)&&!Object.hasOwn(catalog,s)&&!['EN','Dora Factory','◇','—','…'].includes(s))missing.add(s);};
 for(const name of ['popup','manager','approve']){
  const html=readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8');for(const m of html.matchAll(/<[^>]+data-i18n[^>]*>([^<]+)</g))check(m[1]);for(const m of html.matchAll(/data-(?:placeholder|i18n-aria-label)="([^"]+)"/g))check(m[1]);
 }
 for(const name of ['algorithm-ui','review-ui','accounts-ui','approve','keyring-ui','language','keyring','vault','worker','engine','restore']){
  const file=ts.createSourceFile(name,readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const literals=n=>{if(!n)return;if(ts.isStringLiteral(n))check(n.text);else if(ts.isConditionalExpression(n)){literals(n.whenTrue);literals(n.whenFalse);}};
  const visit=n=>{if(ts.isCallExpression(n)){const method=n.expression.getText(file);if(['tr','translate','status','message','setFeedback','feedback','Error'].includes(method))literals(n.arguments[0]);if(method==='uiText'||method==='node')literals(n.arguments[1]);}ts.forEachChild(n,visit);};visit(file);
 }
 assert.deepEqual([...missing].sort(),[]);
});

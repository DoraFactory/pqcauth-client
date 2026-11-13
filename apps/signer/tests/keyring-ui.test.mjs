import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import {assessPassword,generateStrongPassword} from '@dorafactory/pqcauth-core/password';
const source=readFileSync(new URL('../src/keyring-ui.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replace('export function','function');
function fixture(exists=false){
  const nodes=[],events={},calls=[],changes=[];let status={exists,unlocked:false,epoch:0},poll;
  const node=tag=>{const n={tag,children:[],value:'',textContent:'',append(...x){this.children.push(...x);},attributes:{},setAttribute(k,v){this.attributes[k]=v;},focus(){this.focused=true;},click(){return this.onclick?.();}};nodes.push(n);return n;};
  const ctx=vm.createContext({assessPassword,generateStrongPassword,translate:s=>s,document:{documentElement:{lang:'en'},createElement:node},window:{addEventListener:(e,cb)=>events[e]=cb},setInterval:fn=>{poll=fn;return 1;},clearInterval(){},
    keyringCall:async(action,args={})=>{calls.push({action,args});if(action==='status')return {...status};if(action==='unlock'&&args.password==='wrong')throw Error('Wrong signer password');if(action==='lock')status={...status,unlocked:false,epoch:status.epoch+1};else status={exists:true,unlocked:true,epoch:status.epoch};return {...status};},
  });const host=node('main');ctx.host=host;ctx.changed=s=>changes.push(s);vm.runInContext(source+'\nvar gate=mountKeyring(host,changed);',ctx);
  return {nodes,calls,changes,events,host,get:id=>nodes.find(n=>n.id===id),button:text=>nodes.find(n=>n.tag==='button'&&n.textContent===text),flush:()=>new Promise(r=>setTimeout(r,0)),expire:async()=>{status={...status,unlocked:false,epoch:status.epoch+1};await poll();},panel:()=>host.children[1]};
}
test('signer setup requires strong matching password; generated value clears after setup',async()=>{
  const f=fixture();await f.flush();const p=f.get('signer-password'),c=f.get('signer-password-confirm');p.value=c.value='Password1234567890!!!!';p.oninput();assert.equal(f.button('Create password').disabled,false);await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);assert.equal(p.attributes['aria-invalid'],'true');
  f.button('Generate strong password').onclick();const generated=p.value;assert.match(generated,/^[A-Za-z0-9_-]{43}A1!$/);assert.equal(c.value,'');
  c.value=generated;c.oninput();assert.equal(f.button('Create password').disabled,false);await f.button('Create password').onclick();assert.equal(f.panel().hidden,true);assert.equal(p.value,'');assert.equal(c.value,'');assert.equal(f.calls.filter(x=>x.action==='setup').length,1);
});
test('unlock failure clears input; successful session exposes lock and expiry returns to unlock',async()=>{
  const f=fixture(true);await f.flush();const p=f.get('signer-password');assert.equal(f.get('signer-password-confirm').hidden,true);
  p.value='wrong';p.oninput();await f.button('Unlock signer').onclick();assert.equal(p.value,'');assert.equal(f.panel().hidden,false);
  p.value='synthetic';p.oninput();await f.button('Unlock signer').onclick();assert.equal(f.panel().hidden,true);assert.equal(f.button('Lock signer').hidden,false);
  await f.expire();await f.flush();assert.equal(f.panel().hidden,false);assert.equal(f.changes.at(-1).unlocked,false);assert.equal(p.value,'');
  p.value='transient';f.events.pagehide();assert.equal(p.value,'');
});

test('matching short passwords explain exact shortfall and never call setup; mismatch stays actionable',async()=>{
  const f=fixture();await f.flush();const p=f.get('signer-password'),c=f.get('signer-password-confirm');
  p.value=c.value='test-only-12';p.oninput();assert.match(f.get('signer-password-strength').textContent,/12\/15/);
  await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);assert.equal(p.focused,true);assert.equal(p.value,'test-only-12');
  f.button('Generate strong password').onclick();c.value='different';c.oninput();assert.match(f.get('signer-password-match').textContent,/do not match/);
  await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);assert.equal(c.focused,true);
});
test('show and hide toggles both fields; empty submission explains required input',async()=>{
  const f=fixture();await f.flush();await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);
  f.button('Show password').onclick();assert.equal(f.get('signer-password').type,'text');assert.equal(f.get('signer-password-confirm').type,'text');
  f.button('Hide password').onclick();assert.equal(f.get('signer-password').type,'password');assert.equal(f.get('signer-password-confirm').type,'password');
});
test('exactly 15 mixed characters can complete signer setup through the form',async()=>{
  const f=fixture();await f.flush();const p=f.get('signer-password'),c=f.get('signer-password-confirm');
  p.value=c.value='q7!Rm2@Vx9#Lp4z';p.oninput();c.oninput();assert.equal(p.attributes['aria-invalid'],'false');
  await f.button('Create password').onclick();assert.equal(f.calls.filter(x=>x.action==='setup').length,1);assert.equal(f.panel().hidden,true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// DOM mocks can accidentally manufacture missing nodes. Validate actual entry
// markup so a layout edit cannot remove a controller's required element.
test('all static controller targets exist exactly once in each real entry document',()=>{
  for(const [controller,entries] of [['approve',['approve']],['accounts-ui',['popup','manager']]]){
    const source=readFileSync(new URL('../src/'+controller+'.js',import.meta.url),'utf8');
    const targets=[...source.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
    for(const entry of entries){
      const html=readFileSync(new URL('../'+entry+'.html',import.meta.url),'utf8');
      const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
      assert.equal(ids.length,new Set(ids).size,entry+' duplicate ids');
      for(const target of new Set(targets))assert.ok(ids.includes(target),entry+' missing controller target '+target);
    }
  }
});

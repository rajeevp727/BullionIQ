import test from 'node:test';
import assert from 'node:assert/strict';
import {readTheme,persistTheme,nextTheme,installDialogKeyboard,workspacePageFromHash} from './workspace-ui.js';
test('theme preference overrides system and invalid values fall back',()=>{
 const env={localStorage:{getItem:()=> 'dark'},matchMedia:()=>({matches:true})};
 assert.equal(readTheme(env),'dark');
 env.localStorage.getItem=()=> 'invalid';
 assert.equal(readTheme(env),'light');
 assert.equal(readTheme({}),'dark');
});
test('theme persistence is validated and storage failure is harmless',()=>{
 const writes=[]; const env={localStorage:{setItem:(...args)=>writes.push(args)}};
 persistTheme(env,'light');persistTheme(env,'invalid');
 assert.deepEqual(writes,[['bullioniq.theme','light']]);
 assert.doesNotThrow(()=>persistTheme({},'dark'));
 assert.equal(nextTheme('light'),'dark');assert.equal(nextTheme('dark'),'light');
});
test('dialog traps keyboard focus, closes on Escape and restores background',()=>{
 let handler,closed=0; const doc={};
 const item=()=>({isConnected:true,hidden:false,getClientRects:()=>[1],focus(){doc.activeElement=this;}});
 const previous=item(),first=item(),last=item(),background={inert:false};
 doc.activeElement=previous;
 const dialog={querySelectorAll:()=>[first,last],contains:x=>[first,last].includes(x)};
 Object.assign(doc,{querySelector:()=>dialog,querySelectorAll:()=>[background],addEventListener:(_,h)=>handler=h,removeEventListener:()=>handler=null});
 const dispose=installDialogKeyboard(doc,()=>closed++);
 assert.equal(doc.activeElement,first);assert.equal(background.inert,true);
 handler({key:'Tab',shiftKey:true,preventDefault(){}});
 assert.equal(doc.activeElement,last);
 handler({key:'Tab',shiftKey:false,preventDefault(){}});
 assert.equal(doc.activeElement,first);
 handler({key:'Escape',preventDefault(){}});assert.equal(closed,1);
 dispose();assert.equal(background.inert,false);assert.equal(doc.activeElement,previous);assert.equal(handler,null);
});

test('all five workspace routes and old bookmarks resolve to safe pages',()=>{
  for (const name of ['home','prices','portfolio','alerts','settings']) assert.equal(workspacePageFromHash('#'+name),name);
  for (const [old,next] of Object.entries({overview:'home',market:'prices',history:'prices',purchases:'portfolio',more:'settings'})) assert.equal(workspacePageFromHash('#'+old),next);
  for (const invalid of ['', '#unknown', '#constructor', '#__proto__', '#workspace-content', null]) assert.equal(workspacePageFromHash(invalid),'home');
});

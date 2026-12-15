import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app=readFileSync(new URL('./App.jsx',import.meta.url),'utf8');
const tracker=readFileSync(new URL('./PurchaseTracker.jsx',import.meta.url),'utf8');
test('purchase mutation returns local commit when cloud reconciliation fails',()=>{
 const update=app.slice(app.indexOf('async function updateUserData'),app.indexOf('const rawTrisendBase'));
 assert.match(update,/publishData\(local\);[\s\S]*?catch \(error\) \{\s*publishError\([^\n]+\);[\s\S]*?if \(patch\.purchases\) return local;\s*throw error;/);
});
test('purchase submission and deletion share synchronous lock and release it on failure',()=>{
 for(const [start,end] of [['async function addPurchase','async function removePurchase'],['async function removePurchase','function exportCsv']]){
 const fn=tracker.slice(tracker.indexOf(start),tracker.indexOf(end));
 assert.match(fn,/if \([^\n]*savingRef\.current[^\n]*\) return;/);
 assert.match(fn,/savingRef\.current = true; setSaving\(true\);[\s\S]*await onUserDataChange/);
 assert.match(fn,/finally \{ savingRef\.current = false; setSaving\(false\); \}/);
 }
 assert.match(tracker,/disabled=\{saving\}/);
});

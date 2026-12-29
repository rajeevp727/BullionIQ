import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app=readFileSync(new URL('./App.jsx',import.meta.url),'utf8');
const tracker=readFileSync(new URL('./PurchaseTracker.jsx',import.meta.url),'utf8');
test('purchase mutation publishes only after the atomic local transaction succeeds; failures remain visible and retryable',()=>{
 const update=app.slice(app.indexOf('async function updateUserData'),app.indexOf('function accountOperation'));
 assert.match(update,/await transactAccount[\s\S]*?local=document.ledger;[\s\S]*?publishData\(local\);[\s\S]*?catch\(error\)[\s\S]*?throw error;/);
 assert.doesNotMatch(update,/reconcileAndSave|saveUserData|fetchUserData/);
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

test('editing and deletion keep the original reviewed invoice baseline even after background refresh',()=>{
 assert.match(tracker,/editBaseline.current=structuredClone\(record\)/);
 assert.match(tracker,/deleteBaseline.current=structuredClone\(p\)/);
 assert.match(tracker,/purchases:editingId\?\[editBaseline.current\]:\[\]/);
 assert.match(tracker,/purchases:\[deleteBaseline.current\]/);
 const settings=readFileSync(new URL('./SettingsPanel.jsx',import.meta.url),'utf8');
 assert.match(settings,/previous\?\?\{profile:userData.profile,targets:userData.targets,baseline:userData\}/);
 assert.match(settings,/await onSave\(validateSettings\(profile, targets\),draft\?\.baseline\?\?userData\);\s*setDraft\(null\)/);
 assert.match(settings,/draft\?\.profile\?\?userData.profile/);
 assert.match(app,/saveAnonymousUserData\(next\);\s*local=loadAnonymousUserData\(\)/);
});

// Only known BullionIQ recovery keys, never arbitrary localStorage or auth data.
const BASE='bullioniq:user-data:v1';
const MIGRATION=BASE+':legacy-migrated-to';
const ACCOUNT_FIELDS=[['','account-ledger'],[':pending-profile','pending-profile'],[':pending-targets','pending-targets'],[':pending-purchases','pending-purchases'],[':deleted-purchases','deleted-purchases'],[':repair-original','repair-original'],[':mutation-journal','mutation-journal'],[':restore-uncertain','restore-uncertain']];
export const RECOVERY_LABELS=new Set([...ACCOUNT_FIELDS.map(x=>x[1]),'legacy-ledger','legacy-purchases']);
export const archiveMarker=id=>'bullioniq:legacy-vault:v1:'+encodeURIComponent(id);
export function captureLegacy(id,storage=globalThis.localStorage) {
  if(!storage)throw new Error('Browser storage is unavailable.');
  if(id!==null&&(typeof id!=='string'||!id.trim()||id.length>512))throw new Error('Invalid account scope.');
  const migrated=storage.getItem(MIGRATION),owner=storage.getItem(MIGRATION+':owner');
  const entries=[];
  const add=(key,label)=>{const raw=storage.getItem(key);if(raw!=null)entries.push({key,label,raw});};
  if(id!==null){const base=BASE+':account:'+encodeURIComponent(id);for(const [suffix,label] of ACCOUNT_FIELDS)add(base+suffix,label);}
  if(id===null?migrated==null&&owner==null:(migrated===id||owner===id)&&(migrated==null||migrated===id)&&(owner==null||owner===id)){
    add(BASE,'legacy-ledger');add('bullioniq:purchases:v1','legacy-purchases');
  }
  const conflict=[migrated,owner].some(x=>x!==null&&!x.trim())||(migrated!==null&&owner!==null&&migrated!==owner);
  return {migrated,owner,conflict,entries};
}
export function sameCapture(a,b){return JSON.stringify(a)===JSON.stringify(b);}

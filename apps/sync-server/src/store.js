export const MAX_DOCUMENT_CHARS = 16_000_000;
// Ciphertext is ASCII; 900k chunks keep even the largest allowed record
// within D1 transaction statement and row limits. Legacy plaintext uses 200k.
const MAX_STORED_CHARS=64_000_512;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function partsOf(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_STORED_CHARS)
    throw new Error('Account document too large.');
  const parts=[];
  const partChars=text.startsWith('{"format":"bullioniq-aes-gcm-v1"')?900_000:200_000;
  for (let start=0;start<text.length;) {
    let end=Math.min(text.length,start+partChars);
    // Preserve surrogate pairs across SQLite text bindings.
    if (end<text.length && /[\uD800-\uDBFF]/.test(text[end-1])) end--;
    parts.push(text.slice(start,end)); start=end;
  }
  return parts;
}
export function d1AccountStore(database) {
  return {
    async read(key) {
      const {results}=await database.prepare(
        'SELECT h.revision,h.part_count,p.part_index,p.body FROM account_heads h LEFT JOIN account_parts p ON h.account_key=p.account_key AND h.revision=p.revision WHERE h.account_key=? ORDER BY p.part_index'
      ).bind(key).all();
      if (!results.length) {
        // An absent head is not a new account if orphaned data still exists.
        const orphan=await database.prepare('SELECT 1 AS present FROM account_parts WHERE account_key=? LIMIT 1').bind(key).all();
        if(orphan.results.length)throw new Error('Private account head missing.');
        return null;
      }
      const {revision,part_count:count}=results[0];
      if (!uuid.test(revision)||!Number.isInteger(count)||count<1||count>128||count!==results.length||results.some((p,i)=>p.revision!==revision||p.part_index!==i||typeof p.body!=='string'))
        throw new Error('Incomplete private account document.');
      if(results.reduce((n,p)=>n+p.body.length,0)>MAX_STORED_CHARS)throw new Error('Invalid private account document size.');
      const raw=results.map(p=>p.body).join('');
      if (!raw.length||raw.length>MAX_STORED_CHARS) throw new Error('Invalid private account document size.');
      return {revision,raw};
    },
    async compareAndSet(key,expectedRevision,raw) {
      const parts=partsOf(raw);
      const revision=crypto.randomUUID();
      const head=expectedRevision===null ?
        database.prepare('INSERT INTO account_heads(account_key,revision,part_count) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM account_parts WHERE account_key=?) ON CONFLICT(account_key) DO NOTHING').bind(key,revision,parts.length,key) :
        database.prepare('UPDATE account_heads SET revision=?,part_count=? WHERE account_key=? AND revision=?').bind(revision,parts.length,key,expectedRevision);
      const statements=[head];
      for(const [i,body] of parts.entries()) statements.push(database.prepare(
        'INSERT INTO account_parts(account_key,revision,part_index,body) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM account_heads WHERE account_key=? AND revision=?)'
      ).bind(key,revision,i,body,key,revision));
      statements.push(database.prepare(
        'DELETE FROM account_parts WHERE account_key=? AND revision<>? AND EXISTS(SELECT 1 FROM account_heads WHERE account_key=? AND revision=?)'
      ).bind(key,revision,key,revision));
      // D1 batch executes transactionally. On a failed CAS every dependent
      // statement is a no-op; on any error the head and all parts roll back.
      const results=await database.batch(statements);
      if(results.length!==statements.length||results.some(r=>r.success!==true)||![0,1].includes(results[0].meta?.changes))throw new Error('Private account write failed.');
      return results[0].meta.changes===1 ? {revision,raw} : null;
    }
  };
}

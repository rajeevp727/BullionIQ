import { base64, unbase64 } from './account-crypto.js';
import { decodeAccount } from './account-json.js';
import { openRepositoryAccount, REPOSITORY, STORAGE_BRANCH, STORAGE_FORMAT } from './repository-crypto.js';

const api = 'https://api.github.com';
const repo = '/repos/' + REPOSITORY;
const markerPath = 'account-store.json';
const marker = Object.freeze({format:STORAGE_FORMAT,repository:REPOSITORY,branch:STORAGE_BRANCH,encryptedOnly:true});
const shaPattern = /^[a-f0-9]{40}$/;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8',{fatal:true});
const uncertain = () => new Error('Repository write confirmation unavailable. Refresh to verify whether it committed before retrying.');

async function blobSha(raw) {
  const body = encoder.encode(raw);
  const header = encoder.encode('blob '+body.length+'\0');
  const bytes = new Uint8Array(header.length+body.length);
  bytes.set(header); bytes.set(body,header.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}

// Exactly one verified owner, one repository, one branch, one account path.
// No general-purpose GitHub API exposed and no credentials outside this closure.
export async function connectRepositoryStore({accountId, token, recoveryKey, guard, activate=()=>{}, fetchImpl=fetch}) {
  if(typeof guard!=='function'||!guard())throw new Error('Sign in before connecting repository storage.');
  if(typeof token!=='string'||!/^github_pat_[A-Za-z0-9_]{60,}$/.test(token))throw new Error('Enter a fine-grained GitHub personal access token.');
  const cryptoAccount = await openRepositoryAccount(accountId,recoveryKey);
  recoveryKey = '';
  let active=true, tail=Promise.resolve();
  const stop=()=>{active=false;token='';};
  const check=()=>{if(!active||!guard())throw new Error('Repository session ended. Sign in and reconnect.');};
  const endpoint=path=>repo+'/contents/'+path;
  async function request(path,method='GET',body) {
    check();
    if(globalThis.navigator?.onLine===false)throw new Error('Offline. Reconnect before saving shared changes.');
    let response;
    try {
      response=await fetchImpl(api+path,{method,credentials:'omit',redirect:'error',cache:'no-store',
        referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000),
        headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',
          ...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    } catch {check();if(method==='PUT')throw uncertain();throw new Error('GitHub repository unavailable.');}
    check();
    return response;
  }
  async function json(response,write=false) {
    try {return await response.json();}
    catch {if(write)throw uncertain();throw new Error('Invalid GitHub response.');}
  }
  async function readFile(path,{missing=false}={}) {
    const response=await request(endpoint(path)+'?ref='+STORAGE_BRANCH);
    if(response.status===404&&missing)return null;
    if(!response.ok)throw new Error('GitHub account store unavailable. Verify token, repository and storage branch.');
    const value=await json(response);
    check();
    if(value?.type!=='file'||value.path!==path||!shaPattern.test(value.sha)||value.encoding!=='base64'||
      typeof value.content!=='string'||value.content.length>1400000||!Number.isSafeInteger(value.size)||value.size<1||value.size>1000000)
      throw new Error('Invalid GitHub account file.');
    const bytes=unbase64(value.content.replace(/\r?\n/g,''));
    if(bytes.length!==value.size)throw new Error('Invalid GitHub account file size.');
    const raw=decoder.decode(bytes);
    if(await blobSha(raw)!==value.sha)throw new Error('GitHub blob failed integrity verification.');
    check();
    return {sha:value.sha,raw};
  }
  async function verifyMarker() {
    const file=await readFile(markerPath);
    const data=JSON.parse(file.raw);
    if(Object.keys(data).length!==Object.keys(marker).length||Object.keys(marker).some(key=>data[key]!==marker[key]))
      throw new Error('Repository storage marker mismatch.');
  }
  async function read(missing=false) {
    const file=await readFile(cryptoAccount.path,{missing});
    if(!file)return null;
    const document=await cryptoAccount.open(file.raw);
    check();
    return {...file,document};
  }
  async function write(previous, document) {
    const raw=await cryptoAccount.seal(document), sha=await blobSha(raw);
    check();
    // Once the first PUT leaves the browser, a lost response may still mean
    // success. Persist the reconnect requirement before that boundary.
    if(!previous)await activate();
    check();
    const response=await request(endpoint(cryptoAccount.path),'PUT',{
      message:'data: update encrypted account',
      content:base64(encoder.encode(raw)),branch:STORAGE_BRANCH,...(previous?{sha:previous.sha}:{})
    });
    if(response.status===409||response.status===422)throw new Error('Repository account changed or write rejected. Refresh before retrying.');
    if(!response.ok) {
      if(response.status>=500)throw uncertain();
      throw new Error('Repository write rejected. Check token permissions or rate limits; no local fallback was used.');
    }
    const ack=await json(response,true);
    if(ack?.content?.sha!==sha||ack.content.path!==cryptoAccount.path)throw uncertain();
    let verified;
    try {verified=await read();} catch {throw uncertain();}
    if(!verified||verified.sha!==sha||verified.raw!==raw)throw uncertain();
    return verified.document;
  }
  const ordered=operation=>{
    const result=tail.catch(()=>{}).then(()=>{check();return operation();});
    tail=result.catch(()=>{});return result;
  };
  try {
    const identity=await request('/user');
    if(!identity.ok)throw new Error('Fine-grained GitHub token rejected.');
    const user=await json(identity);
    if(user?.id!==41622249||user.login?.toLowerCase()!=='rajeevp727')throw new Error('Only the BullionIQ repository owner can connect.');
    const response=await request(repo);
    if(!response.ok)throw new Error('BullionIQ repository unavailable.');
    const metadata=await json(response);
    if(metadata?.id!==1474693665||metadata.full_name?.toLowerCase()!==REPOSITORY.toLowerCase()||metadata.private!==false||metadata.archived||metadata.fork)
      throw new Error('Repository identity or visibility changed.');
    await verifyMarker();
    check();
    return Object.freeze({
      close:stop,
      connect:()=>ordered(async()=>{
        const result=await read(true);
        if(!result)throw new Error('No encrypted account found. Check your original recovery key.');
        check();
        await activate();
        check();
        return result.document;
      }),
      // New remote files are created only by an explicitly confirmed action.
      create:localSeed=>ordered(async()=>{
        if(await read(true))throw new Error('This encrypted account already exists. Connect instead.');
        const doc=decodeAccount(JSON.stringify(await localSeed()),accountId);
        check(); return write(null,doc);
      }),
      transact:mutate=>ordered(async()=>{
        const current=await read();
        if(!mutate)return current.document;
        const next=mutate(current.document);
        if(next===current.document)return next;
        return write(current,next);
      })
    });
  } catch(error){stop();throw error;}
}

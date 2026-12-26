import { mkdir, lstat, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { requirePrivateRecoveryDestination, publishPrivateRecoveryFile, readPrivateRecoveryFile } from './private-backup.mjs';
import { verifyRoot, MARKER, FORMAT, syncDirectory } from '../apps/worker/src/unified-account-store.js';

const check=(condition,code)=>{if(!condition)throw new Error(code);};
const linux=()=>check(process.platform==='linux'&&typeof JSON.rawJSON==='function','LINUX_AND_NODE_RAW_JSON_REQUIRED');
const summary=(status,initialized)=>({status,initialized,accounts:0,storageProvider:'UnifiedJson',
  sourceDataIndependentlyVerified:false,liveDeploymentVerified:false,durableHostVerified:false});

// Before the first write only. Reject extra files, old layouts, invalid markers, links and unsafe modes.
export async function verifyEmptyRoot(target,{offline=false}={}) {
  linux();check(offline,'STOP_API_AND_WORKER_FIRST');
  await verifyRoot(target);
  check(((await lstat(target)).mode&0o7777)===0o700,'PRIVATE_ROOT_MODE_INVALID');
  const entries=await readdir(target);
  check(entries.length===1&&entries[0]===MARKER,'ROOT_NOT_PRISTINE');
  const marker=join(target,MARKER);
  check(((await lstat(marker)).mode&0o7777)===0o600,'PRIVATE_MARKER_MODE_INVALID');
  check((await readPrivateRecoveryFile(marker)).equals(Buffer.from(FORMAT)),'FORMAT_MARKER_BYTES_INVALID');
  return summary('empty_root_verified',true);
}

// Never initialize an existing directory, including an empty mount path.
// The operator must attest there are no existing accounts and that all writers are stopped.
export async function initializeEmptyRoot(target,{apply=false,offline=false,confirmedNoData=false}={}) {
  linux();
  await requirePrivateRecoveryDestination(target);
  if(!apply)return summary('empty_destination_plan_validated',false);
  check(offline,'STOP_API_AND_WORKER_FIRST');
  check(confirmedNoData,'NO_EXISTING_DATA_CONFIRMATION_REQUIRED');
  await mkdir(target,{mode:0o700});
  check((await readdir(target)).length===0,'NEW_ROOT_NOT_EMPTY');
  await syncDirectory(target);
  // Publish the exact marker only in the newly reserved private root.
  await publishPrivateRecoveryFile(join(target,MARKER),Buffer.from(FORMAT));
  await syncDirectory(dirname(target));
  return verifyEmptyRoot(target,{offline:true});
}

async function main() {
  check(process.env.GITHUB_ACTIONS!=='true','OPERATOR_ONLY');
  const [command,target,...flags]=process.argv.slice(2);
  const has=flag=>flags.includes(flag), valid=flags.every(f=>['--apply','--offline','--confirm-no-existing-data'].includes(f));
  check(target&&valid&&new Set(flags).size===flags.length,'INVALID_ARGUMENTS');
  if(command==='initialize') {
    check(has('--apply')?flags.length===3:flags.length===0,'INVALID_INITIALIZATION_FLAGS');
    return initializeEmptyRoot(target,{apply:has('--apply'),offline:has('--offline'),confirmedNoData:has('--confirm-no-existing-data')});
  }
  if(command==='verify'&&flags.length===1&&has('--offline'))return verifyEmptyRoot(target,{offline:true});
  throw new Error('INVALID_COMMAND');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {console.log(JSON.stringify(await main()));}
  catch {console.error('Clean initialization refused: check new private destination, no-data confirmation, offline state and permissions. Never overwrite or mark an existing root.');process.exitCode=1;}
}

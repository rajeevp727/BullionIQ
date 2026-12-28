import { useRef, useState } from 'react';
import { repositorySetup } from './repository-setup.js';

export default function RepositorySyncPanel({lastSync,onRefresh,connected,required,connecting,onConnect,onDeviceOnly}) {
  const token=useRef(null), key=useRef(null);
  const [setup]=useState(repositorySetup);
  const [creating,setCreate]=useState(false);
  const create=creating && !required;
  const [confirmed,setConfirmed]=useState(false);
  const [generated,setGenerated]=useState('');
  const [message,setMessage]=useState('');
  async function submit(event) {
    event.preventDefault();
    if(!confirmed||connecting)return;
    let recoveryKey;
    try { recoveryKey=setup.take({create,required,entered:key.current.value}); }
    catch(error){setMessage(error.message);setConfirmed(false);return;}
    const credentials={token:token.current.value.trim(),recoveryKey,create};
    setCreate(false);
    token.current.value='';key.current.value='';setGenerated('');setConfirmed(false);setMessage('');
    try {await onConnect(credentials);setMessage('Encrypted repository account connected.');}
    catch(error){setMessage(error.message);}
  }
  return <section className="mini-panel" aria-labelledby="repo-sync-title">
    <h2 id="repo-sync-title">GitHub account storage</h2>
    <p className="hint">{connected?'Encrypted shared account connected. Purchases, settings and alerts use the repository.':required?'Reconnect with your original key before editing the shared account.':'Device-only storage. Connect your personal GitHub account to synchronize across devices.'}</p>
    {connected && <div className="integration-note">
      <span role="status">{lastSync ? 'Last verified sync · '+lastSync.toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST' : 'Awaiting sync confirmation'}</span>
      <button className="text-button" type="button" disabled={connecting} onClick={onRefresh}>Sync now</button>
    </div>}
    {connected ? <button className="text-button" disabled={connecting} onClick={async()=>{try{if(await onDeviceOnly())setMessage('Device-only storage selected.');}catch(error){setMessage(error.message);}}}>Switch to device-only storage</button> :
      <form onSubmit={submit} autoComplete="off">
        <label>Fine-grained GitHub token<input ref={token} type="password" autoComplete="off" spellCheck={false} required disabled={connecting}/></label>
        {!required && <label><input type="checkbox" checked={create} disabled={connecting} onChange={event=>{
          setup.clear();setCreate(event.target.checked);setConfirmed(false);
          key.current.value='';setGenerated('');setMessage('');
        }}/> Create a new shared account from this device</label>}
        {create && !generated && <button className="text-button" type="button" disabled={connecting} onClick={()=>{
          setGenerated(setup.generate());setConfirmed(false);setMessage('');
        }}>Generate new recovery key</button>}
        {create && generated && <label>Save this key separately before continuing
          <input readOnly value={generated} autoComplete="off" spellCheck={false} onFocus={event=>event.target.select()}/>
        </label>}
        <label>{create?'Confirm the recovery key you saved':'256-bit repository recovery key'}
          <input ref={key} type="password" autoComplete="off" spellCheck={false} required disabled={connecting || (create && !generated)} onChange={()=>setConfirmed(false)}/>
        </label>
        <p className="hint">Only use a short-lived token scoped to BullionIQ with Contents read/write, never Workflow permissions. The token can write other repository files; use only a trusted device. Encrypted files, sizes and commit history are public. Keep your recovery key separately; losing it means losing access.</p>
        <label><input type="checkbox" checked={confirmed} disabled={connecting} onChange={event=>setConfirmed(event.target.checked)}/> I saved the recovery key and backed up any existing local records. I understand the repository and token risks.</label>
        <button className="primary-button" disabled={!confirmed||connecting||(create&&!generated)}>{connecting?'Connecting…':create?'Create encrypted repository account':'Connect existing account'}</button>
        {required && <button className="text-button" type="button" disabled={connecting} onClick={async()=>{try{if(await onDeviceOnly())setMessage('Device-only storage selected.');}catch(error){setMessage(error.message);}}}>Switch explicitly to device-only storage</button>}
      </form>}
    <p role="status" className="integration-note">{message}</p>
    <p className="hint">Credentials are never saved by BullionIQ; reconnect after signing out or reloading. Do not paste credentials in chat.</p>
  </section>;
}

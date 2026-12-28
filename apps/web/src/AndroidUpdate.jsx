import {useState} from 'react';
import {availableBuild} from './android-version.js';

export function AndroidUpdate() {
  const current=Number(navigator.userAgent.match(/\bBullionBuild\/(\d+)\b/)?.[1]);
  const [message,setMessage]=useState('');
  const [newer,setNewer]=useState(false);
  const [busy,setBusy]=useState(false);
  if (!current || !window.BullionIQFiles) return null;
  async function check(){
    setBusy(true);
    setNewer(false);
    try {
      const response=await fetch('https://api.github.com/repos/rajeevp727/BullionIQ/releases/latest',
        {credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
      if (!response.ok) throw new Error();
      const build=availableBuild(await response.json(),current);
      setNewer(Boolean(build));
      setMessage(build?'Build '+build+' is available. Back up before updating.':'No newer release.');
    } catch {setMessage('No verified release available. Try again later.');}
    finally {setBusy(false);}
  }
  return <section className="integration-note">
    <button type="button" className="text-button" onClick={()=>window.BullionIQFiles.postMessage("configure-lock")}>Manage biometric or device lock</button>
    <strong>Android build {current}</strong>
    <button type="button" className="text-button" disabled={busy} onClick={check}>{busy?'Checking…':'Check for updates'}</button>
    <p role="status">{message}</p>
    {newer && <button type="button" className="text-button" onClick={()=>window.BullionIQFiles.postMessage('open-verified-releases')}>Get APK from GitHub</button>}
  </section>;
}

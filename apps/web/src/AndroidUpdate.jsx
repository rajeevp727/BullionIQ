import {useState} from 'react';
import {availableBuild,webBuild} from './android-version.js';

export function AndroidUpdate() {
  const current=Number(navigator.userAgent.match(/\bBullionBuild\/(\d+)\b/)?.[1]);
  const [message,setMessage]=useState('');
  const [newer,setNewer]=useState(false);
  const [webNewer,setWebNewer]=useState(false);
  const [busy,setBusy]=useState(false);
  if (!current || !window.BullionIQFiles) return null;
  async function check(){
    setBusy(true);setNewer(false);setWebNewer(false);
    const options={credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)};
    const [web,apk]=await Promise.allSettled([
      (async()=>{
        // Query bypasses the offline service worker's cached shell.
        const response=await fetch('/?bullioniq-update='+Date.now(),options);
        if(!response.ok)throw new Error();
        const latest=new DOMParser().parseFromString(await response.text(),'text/html');
        return webBuild(latest)!==webBuild(document);
      })(),
      (async()=>{
        const response=await fetch('https://api.github.com/repos/rajeevp727/BullionIQ/releases/latest',options);
        if(response.status===404)return 'unpublished';
        if(!response.ok)throw new Error();
        try{return availableBuild(await response.json(),current);}catch{return 'unpublished';}
      })()
    ]);
    setWebNewer(web.status==='fulfilled'&&web.value===true);
    setNewer(apk.status==='fulfilled'&&typeof apk.value==='number');
    const webMessage=web.status==='rejected'?'Web update check unavailable.':web.value?'Web update available.':'Web app is up to date.';
    const apkMessage=apk.status==='rejected'?'APK release check unavailable.':apk.value==='unpublished'?'No verified APK release published.':apk.value?'Android build '+apk.value+' is available.':'Android APK is up to date.';
    setMessage(webMessage+' '+apkMessage);setBusy(false);
  }
  return <section className="integration-note">
    <button type="button" className="text-button" onClick={()=>window.BullionIQFiles.postMessage("configure-lock")}>Manage biometric or device lock</button>
    <strong>Android build {current}</strong>
    <button type="button" className="text-button" disabled={busy} onClick={check}>{busy?'Checking…':'Check for updates'}</button>
    <p role="status">{message}</p>
    {webNewer && <button type="button" className="text-button" onClick={()=>{if(window.confirm('Save your edits before reloading. Apply the web update now?'))window.location.reload();}}>Apply web update</button>}
    {newer && <button type="button" className="text-button" onClick={()=>window.BullionIQFiles.postMessage('open-verified-releases')}>Get APK from GitHub</button>}
  </section>;
}

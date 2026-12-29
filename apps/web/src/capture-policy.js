import { useEffect, useState } from 'react';

let sequence = 0;
export const captureMode = (section, panel) => !panel && ['home','prices'].includes(section) ? 'public' : 'private';
export const captureSupported = (context = globalThis) => /(?:^|\s)BullionCapture\/1(?:\s|$)/.test(context.navigator?.userAgent || '');
export function useCapturePolicy(section, panel, onMarketCity) {
  const supported = captureSupported();
  const mode = captureMode(section,panel);
  const [gate,setGate] = useState({mode,confirmed:false});
  if (gate.mode !== mode) setGate({mode,confirmed:false});
  useEffect(()=>{
    if (!supported) return;
    const bridge = globalThis.BullionIQFiles;
    if (!bridge?.postMessage) return;
    const command = 'capture:'+mode+':'+(++sequence);
    const receive = event => {
      if (event.data === command) setGate({mode,confirmed:true});
      else if (typeof event.data === 'string' && event.data.startsWith('market-city:')) onMarketCity?.(event.data.slice(12));
    };
    bridge.onmessage = receive;
    bridge.postMessage(command);
    return ()=>{ bridge.onmessage = null; };
  },[supported,mode,onMarketCity]);
  return { supported, privateReady: !supported || (mode === 'private' && gate.mode === mode && gate.confirmed) };
}

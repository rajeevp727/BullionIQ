export const IDLE_MS = 10 * 60 * 1000;

// Recheck the deadline on resume before allowing input to extend the session.
export function watchIdle(win, expire, now=Date.now) {
  let deadline=now()+IDLE_MS, timer, stopped=false;
  function check(event) {
    if(stopped)return;
    const remaining=deadline-now();
    if(remaining<=0){dispose();expire();return;}
    if(event?.isTrusted && ['pointerdown','keydown','input','wheel'].includes(event.type))
      deadline=now()+IDLE_MS;
    win.clearTimeout(timer);
    timer=win.setTimeout(check,Math.max(1,deadline-now()));
  }
  const events=['pointerdown','keydown','input','wheel','focus','pageshow','visibilitychange'];
  function dispose(){
    stopped=true;
    win.clearTimeout(timer);
    for(const name of events)win.removeEventListener(name,check,true);
  }
  for(const name of events)win.addEventListener(name,check,true);
  check();
  return dispose;
}

// Only refresh the current snapshot. Never queue or replay a user's mutation.
export function watchSync(win, refresh, status, shared) {
  let busy=false, stopped=false, pending=false;
  function offline(){if(shared)status('Offline. Shared changes cannot be saved. Keep unsaved drafts open.');}
  async function run(){
    if(stopped || win.document.hidden)return;
    if(shared && win.navigator.onLine===false){offline();return;}
    if(busy){pending=true;return;}
    busy=true;
    try {
      await refresh();
      if(!stopped) {
        if(shared && win.navigator.onLine===false)offline();
        else status('');
      }
    } catch(error) {
      if(!stopped)status(error.message || 'Refresh failed. Check your connection.');
    } finally {
      busy=false;
      if(pending){pending=false;void run();}
    }
  }
  const timer=win.setInterval(run,shared?30000:60000);
  const events=shared?['focus','online','visibilitychange']:['visibilitychange'];
  for(const name of events)win.addEventListener(name,run,true);
  if(shared)win.addEventListener('offline',offline);
  void run();
  return ()=>{
    stopped=true;
    win.clearInterval(timer);
    for(const name of events)win.removeEventListener(name,run,true);
    win.removeEventListener('offline',offline);
  };
}

export function availableBuild(release,current) {
  const match=/^android-(\d{1,9})$/.exec(release?.tag_name);
  if(!match || release.draft!==false || release.prerelease!==false ||
      !release.assets?.some(asset=>asset.name==='BullionIQ.apk' && asset.state==='uploaded' &&
      asset.browser_download_url==='https://github.com/rajeevp727/BullionIQ/releases/download/'+release.tag_name+'/BullionIQ.apk'))
    throw new Error('No stable APK found.');
  return Number(match[1])>current ? Number(match[1]) : null;
}

// Vite content hashes identify the deployed application, separately from APK versions.
export function webBuild(doc) {
  const js=doc.querySelector('script[type="module"][src]')?.getAttribute('src');
  const css=doc.querySelector('link[rel="stylesheet"][href]')?.getAttribute('href');
  const asset=/^\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;
  if(!asset.test(js)||!asset.test(css)||!js.endsWith('.js')||!css.endsWith('.css'))throw new Error('Invalid web release.');
  return js+'|'+css;
}

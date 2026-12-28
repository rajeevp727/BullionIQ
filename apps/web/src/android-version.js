export function availableBuild(release,current) {
  const match=/^android-(\d{1,9})$/.exec(release?.tag_name);
  if(!match || release.draft!==false || release.prerelease!==false ||
      !release.assets?.some(asset=>asset.name==='BullionIQ.apk' && asset.state==='uploaded' &&
      asset.browser_download_url==='https://github.com/rajeevp727/BullionIQ/releases/download/'+release.tag_name+'/BullionIQ.apk'))
    throw new Error('No stable APK found.');
  return Number(match[1])>current ? Number(match[1]) : null;
}

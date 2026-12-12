export function validateSettings(profile, targets) {
  if (typeof profile.name !== 'string' || profile.name.trim().length > 100) throw new Error('Name must be at most 100 characters.');
  const dob = profile.dob || '';
  if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || !Number.isFinite(Date.parse(dob)) || new Date(dob).toISOString().slice(0,10) !== dob || dob < '0001-01-01')) throw new Error('Enter a valid date of birth.');
  const result = {};
  for (const metal of ['gold','silver']) {
    const raw = targets[metal];
    if ((typeof raw !== 'number' && typeof raw !== 'string') || String(raw).trim() === '' || !Number.isFinite(Number(raw)) || Number(raw) < 0 || Number(raw) > 100000) throw new Error('Targets must be between 0 and 100000 grams.');
    result[metal] = Number(raw);
  }
  return {profile:{name:profile.name.trim(),dob},targets:result};
}

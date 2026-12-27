export function normalizeAlertPreferences(input) {
  if (typeof input?.monthlyReminder !== 'boolean') throw new Error('Invalid monthly reminder preference.');
  const result = { monthlyReminder: input.monthlyReminder };
  if (input.emailDelivery !== undefined) {
    if (typeof input.emailDelivery !== 'boolean') throw new Error('Invalid email delivery preference.');
    result.emailDelivery = input.emailDelivery;
  }
  for (const metal of ['gold', 'silver']) {
    const rule = input[metal];
    const dipPct = typeof rule?.dipPct === 'string' && rule.dipPct.trim() ? Number(rule.dipPct) : rule?.dipPct;
    if (typeof rule?.enabled !== 'boolean' || !Number.isFinite(dipPct) || dipPct <= 0 || dipPct > 100)
      throw new Error('Enter a dip threshold above 0 and at most 100 for each metal.');
    result[metal] = { enabled: rule.enabled, dipPct };
  }
  return result;
}

const metals = ['gold', 'silver'];
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;

export function evaluateAlerts({ report, preferences, history = [], today }) {
  if (!validDate(today) || !Array.isArray(history)) throw new Error('Invalid alert evaluation input');
  const seen = new Set(history.map(item => item.id));
  const events = [];
  function add(event) {
    if (!seen.has(event.id)) {
      events.push({ ...event, createdDate: today, deliveryStatus: 'pending' });
      seen.add(event.id);
    }
  }
  for (const metal of metals) {
    const rule = preferences?.[metal];
    const row = report?.[metal];
    if (rule?.enabled !== true || !Number.isFinite(rule.dipPct) || rule.dipPct <= 0 || rule.dipPct > 100) continue;
    if (report?.asOfDate !== today || row?.status !== 'OK' || row?.signal !== 'BUY' ||
        !validDate(row.asOf) || row.asOf > today ||
        Date.parse(today) - Date.parse(row.asOf) > 4 * 86400000 ||
        !Number.isFinite(row.priceInrPerGram) || row.priceInrPerGram <= 0 ||
        !Number.isFinite(row.drawdownFrom30dHighPct) || row.drawdownFrom30dHighPct < -100 ||
        row.drawdownFrom30dHighPct > -rule.dipPct) continue;
    add({ id: `dip:${metal}:${row.asOf}`, type: 'price-dip', metal,
      observationDate: row.asOf, priceInrPerGram: row.priceInrPerGram,
      dipPct: -row.drawdownFrom30dHighPct });
  }
  if (preferences?.monthlyReminder === true && today.slice(8) === '05')
    add({ id: `monthly:${today.slice(0,7)}`, type: 'monthly-reminder' });
  return events;
}

 // Pending alerts are rechecked against current opt-in settings and expiry
 // before simulation. Never deliver a historical event outside its window.
export function pendingAlertDisposition(event, preferences, today) {
  if (!validDate(today) || !validDate(event?.createdDate) || event.createdDate > today) return 'cancelled';
  if (event.type === 'monthly-reminder') {
    if (preferences?.monthlyReminder !== true) return 'cancelled';
    return event.createdDate.slice(0,7) === today.slice(0,7) ? 'pending' : 'expired';
  }
  if (event.type !== 'price-dip' || !metals.includes(event.metal) || !validDate(event.observationDate) || event.observationDate > today) return 'cancelled';
  const rule = preferences?.[event.metal];
  if (rule?.enabled !== true || !Number.isFinite(rule.dipPct) || rule.dipPct <= 0 || rule.dipPct > 100 ||
      !Number.isFinite(event.dipPct) || event.dipPct < rule.dipPct || event.dipPct > 100 ||
      !Number.isFinite(event.priceInrPerGram) || event.priceInrPerGram <= 0) return 'cancelled';
  return Date.parse(today) - Date.parse(event.observationDate) > 4 * 86400000 ? 'expired' : 'pending';
}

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
    if (rule?.enabled===true && Number.isFinite(rule.targetPrice) && rule.targetPrice>0 &&
        report?.asOfDate===today && row?.status==='OK' && validDate(row.asOf) &&
        row.asOf<=today && Date.parse(today)-Date.parse(row.asOf)<=4*86400000 &&
        Number.isFinite(row.priceInrPerGram) && row.priceInrPerGram>0 && row.priceInrPerGram<=rule.targetPrice) {
      add({id:'target:'+metal+':'+row.asOf,type:'target-price',metal,observationDate:row.asOf,
        priceInrPerGram:row.priceInrPerGram,targetPrice:rule.targetPrice});
    }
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

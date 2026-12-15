const mean = (sum,count) => count ? sum / count : null;
const pct = (current, reference) => reference ? ((current - reference) / reference) * 100 : null;

export function analyseMetal(metal, observations, asOfDate) {
  const rows = observations
    .filter(x => x.metal === metal && x.date <= asOfDate && Number.isFinite(x.priceInrPerGram) && x.priceInrPerGram > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = rows.at(-1);
  if (!latest) return { metal, signal: 'WAIT', status: 'NO_DATA', reasons: ['No verified price observation is available.'] };

  const prior = rows.at(-2);
  const previousMonthKey = (() => { const d = new Date(`${asOfDate}T00:00:00Z`); d.setUTCDate(1); d.setUTCDate(0); return d.toISOString().slice(0, 7); })();
  const currentMonthKey = asOfDate.slice(0,7);
  const count7=Math.min(rows.length,7), count30=Math.min(rows.length,30), count90=Math.min(rows.length,90);
  let sum7=0,sum30=0,sum90=0,monthSum=0,monthCount=0,previousSum=0,previousCount=0;
  let windowLow30=Infinity,windowHigh30=-Infinity;
  // Ascending accumulation preserves the original floating-point summation order.
  for(let i=0;i<rows.length;i++){
    const row=rows[i],price=row.priceInrPerGram,month=row.date.slice(0,7),remaining=rows.length-i;
    if(remaining<=90)sum90+=price;
    if(remaining<=30){sum30+=price;windowLow30=Math.min(windowLow30,price);windowHigh30=Math.max(windowHigh30,price);}
    if(remaining<=7)sum7+=price;
    if(month===currentMonthKey){monthSum+=price;monthCount++;}
    else if(month===previousMonthKey){previousSum+=price;previousCount++;}
  }
  const ageDays = Math.floor((Date.parse(`${asOfDate}T00:00:00Z`) - Date.parse(`${latest.date}T00:00:00Z`)) / 86400000);
  const stale = ageDays > 4;
  const average7=mean(sum7,count7),average30=mean(sum30,count30),average90=mean(sum90,count90);
  const monthAverage=mean(monthSum,monthCount),previousMonthAverage=mean(previousSum,previousCount);
  const drawdownFrom30dHigh = windowHigh30 ? pct(latest.priceInrPerGram, windowHigh30) : null;
  const reasons = [];
  let score = 0;

  if (stale) reasons.push(`Latest provider observation is ${ageDays} days old; signal suppressed.`);
  if (count30 < 10) reasons.push('Fewer than 10 observations are available; more history is needed.');
  if (prior) {
    const dayMove = pct(latest.priceInrPerGram, prior.priceInrPerGram);
    if (dayMove <= -1) { score += 1; reasons.push(`Down ${Math.abs(dayMove).toFixed(2)}% versus the previous observation.`); }
    if (dayMove >= 1) { score -= 1; reasons.push(`Up ${dayMove.toFixed(2)}% versus the previous observation.`); }
  }
  if (average30 && latest.priceInrPerGram < average30 * 0.985) { score += 1; reasons.push('Price is at least 1.5% below its 30-observation average.'); }
  if (average30 && latest.priceInrPerGram > average30 * 1.015) { score -= 1; reasons.push('Price is at least 1.5% above its 30-observation average.'); }
  if (drawdownFrom30dHigh !== null && drawdownFrom30dHigh <= -3) { score += 1; reasons.push('Price is at least 3% below its 30-observation high.'); }
  if (average7 && average30 && average7 > average30 * 1.01) { score -= 1; reasons.push('Short-term average is running above the 30-observation average.'); }
  if (average7 && average30 && average7 < average30 * 0.99) { score += 1; reasons.push('Short-term average is running below the 30-observation average.'); }
  if (previousMonthAverage && monthAverage && monthAverage > previousMonthAverage * 1.03) reasons.push('Month-to-date average is more than 3% above the previous calendar-month average.');
  if (!reasons.length) reasons.push('No meaningful discount condition has been detected.');

  const enoughHistory = count30 >= 10 && average30 !== null;
  const signal = !stale && enoughHistory && score >= 2 ? 'BUY' : 'WAIT';
  return {
    metal, signal, status: stale ? 'STALE_DATA' : enoughHistory ? 'OK' : 'INSUFFICIENT_HISTORY',
    asOf: latest.date, source: latest.source ?? null, sourceUrl: latest.sourceUrl ?? null,
    retrievedAt: latest.retrievedAt ?? null,
    priceInrPerGram: latest.priceInrPerGram, observationCount: rows.length,
    previousObservation: prior?.priceInrPerGram ?? null,
    average7d: average7, average30d: average30, average90d: average90,
    currentMonthAverage: monthAverage, previousMonthAverage,
    low30d: windowLow30, high30d: windowHigh30, drawdownFrom30dHighPct: drawdownFrom30dHigh,
    score, reasons,
    methodology: 'Rule-based indicator, not a guarantee or personalised financial advice.'
  };
}

export function buildReport(observations, asOfDate) {
  return {
    asOfDate,
    generatedAt: new Date().toISOString(),
    source: 'IBJA benchmark rates via India API',
    sourceUrl: 'https://ibjarates.com/',
    gold: analyseMetal('gold', observations, asOfDate),
    silver: analyseMetal('silver', observations, asOfDate)
  };
}

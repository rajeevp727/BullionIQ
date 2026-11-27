const PURITY_BY_KARAT = { 18: 750, 22: 916, 24: 999 };

export function normalizePurity(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  const karat = raw.match(/^(18|22|24)\\s*k$/);
  const purity = karat ? PURITY_BY_KARAT[karat[1]] : Number(raw);
  if (!Number.isFinite(purity) || purity < 1 || purity > 999) {
    throw new Error('Purity must be a value from 1 to 999, or 18K, 22K or 24K.');
  }
  return purity;
}

export function compareInvoiceToBenchmark({ metal, purity, benchmarkRatePerGram, landedRatePerGram }) {
  if (!['gold', 'silver'].includes(metal)) throw new Error('Metal must be gold or silver.');
  const benchmark = Number(benchmarkRatePerGram);
  const landed = Number(landedRatePerGram);
  if (!Number.isFinite(benchmark) || benchmark <= 0) return null;
  if (!Number.isFinite(landed) || landed <= 0) throw new Error('Invoice landed rate must be greater than zero.');
  const fineness = normalizePurity(purity);
  const adjustedBenchmarkPerGram = benchmark * fineness / 999;
  const differencePerGram = landed - adjustedBenchmarkPerGram;
  return {
    purity: fineness,
    adjustedBenchmarkPerGram: round2(adjustedBenchmarkPerGram),
    landedRatePerGram: round2(landed),
    differencePerGram: round2(differencePerGram),
    premiumPercent: round2(differencePerGram / adjustedBenchmarkPerGram * 100),
    assessment: differencePerGram > 0.005 ? 'ABOVE BENCHMARK' : differencePerGram < -0.005 ? 'BELOW BENCHMARK' : 'AT BENCHMARK'
  };
}

const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;

const startDate = process.env.ANALYSIS_START_DATE ?? '2026-10-02';
const timezone = process.env.TZ ?? 'Asia/Kolkata';

console.log('BullionIQ daily worker');
console.log({ startDate, timezone });
console.log('No market provider configured. Skipping collection and recommendations safely.');

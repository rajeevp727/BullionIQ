export const cities = {
  hyderabad:'Hyderabad, Telangana', ahmedabad:'Ahmedabad, Gujarat',
  bangalore:'Bengaluru, Karnataka', chennai:'Chennai, Tamil Nadu',
  delhi:'Delhi', kolkata:'Kolkata, West Bengal', mumbai:'Mumbai, Maharashtra',
  pune:'Pune, Maharashtra'
};

export function validRate(row,day) {
  if (!row || row.date!==day || Object.keys(row).length!==5) return false;
  const {gold24,gold22,gold18,silver}=row;
  return [gold24,gold22,gold18,silver].every(n=>Number.isFinite(n) && n>0) &&
    gold24>gold22 && gold22>gold18 && gold18>silver &&
    Math.abs(gold22/gold24-22/24)<0.01 && Math.abs(gold18/gold24-0.75)<0.01;
}

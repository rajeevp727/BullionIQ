export const groups = {
  'Andhra Pradesh': ["visakhapatnam","vijayawada"],
  'Arunachal Pradesh': ["itanagar"],
  'Assam': ["guwahati","dibrugarh"],
  'Bihar': ["patna","gaya"],
  'Chhattisgarh': ["raipur","bilaspur"],
  'Goa': ["panaji","margao"],
  'Gujarat': ["ahmedabad","surat"],
  'Haryana': ["gurgaon","faridabad"],
  'Himachal Pradesh': ["shimla","dharamshala"],
  'Jharkhand': ["ranchi","jamshedpur"],
  'Karnataka': ["bangalore","mysore"],
  'Kerala': ["kochi","thiruvananthapuram"],
  'Madhya Pradesh': ["bhopal","indore"],
  'Maharashtra': ["mumbai","pune"],
  'Manipur': ["imphal"],
  'Meghalaya': ["shillong","tura"],
  'Mizoram': ["aizawl"],
  'Nagaland': ["kohima","dimapur"],
  'Odisha': ["bhubaneswar","cuttack"],
  'Punjab': ["amritsar","ludhiana"],
  'Rajasthan': ["jaipur","jodhpur"],
  'Sikkim': ["gangtok"],
  'Tamil Nadu': ["chennai","coimbatore"],
  'Telangana': ["hyderabad","warangal"],
  'Tripura': ["agartala"],
  'Uttar Pradesh': ["lucknow","noida"],
  'Uttarakhand': ["dehradun"],
  'West Bengal': ["kolkata","siliguri"],
  'Delhi': ["delhi"]
};
const names = {bangalore:'Bengaluru',mysore:'Mysuru',gurgaon:'Gurugram'};
export const cities = {};
for (const [state,ids] of Object.entries(groups)) {
  for (const id of ids) {
    const name = names[id] || id[0].toUpperCase()+id.slice(1);
    cities[id] = name===state ? name : name+', '+state;
  }
}

function recent(date,day) {
  const age = Date.parse(day)-Date.parse(date);
  return typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && age>=0 && age<=7*86400000 &&
    new Date(date).toISOString().startsWith(date);
}

export function validRate(row,day) {
  if (!row || !recent(row.date,day) ||
      Object.keys(row).some(k=>!['date','gold24','gold22','gold18','silver','silverDate','indicative'].includes(k)) ||
      ('indicative' in row && row.indicative!==true) ||
      ('silverDate' in row && !recent(row.silverDate,day))) return false;
  const {gold24,gold22,gold18,silver}=row;
  return [gold22,gold18,silver].every(n=>Number.isFinite(n) && n>0) &&
    gold22>gold18 && gold18>silver && Math.abs(gold18/gold22-18/22)<0.01 &&
    ((row.indicative && gold24===null) ||
     (Number.isFinite(gold24) && gold24>gold22 && Math.abs(gold22/gold24-22/24)<0.01 &&
      Math.abs(gold18/gold24-0.75)<0.01));
}

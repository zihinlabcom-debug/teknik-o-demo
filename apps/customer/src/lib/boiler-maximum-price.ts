import type {BoilerPrice} from './boiler-supabase';

// T152 — maximum price for a boiler pre-diagnosis.
// The customer pays at most this amount before a technician arrives. The engine never
// invents a price: every plausible candidate must have exactly one current, verifiable
// boiler_repair_pricing row, and the maximum is the most expensive of those rows
// (one fault is repaired, so the worst plausible case bounds the visit).
// Plausible = every candidate at or above MIN_CANDIDATE_PROBABILITY, extended in descending
// order until at least MIN_COVERED_PROBABILITY of the relative weight is covered.
export const MAX_PRICE_MIN_CANDIDATE_PROBABILITY=5;
export const MAX_PRICE_MIN_COVERED_PROBABILITY=95;

export interface BoilerMaximumPrice {
  version:1; basis:'max_over_plausible_candidates'; currency:'TRY';
  subtotal:number; serviceFee:number; totalAmount:number; laborMax:number; partMax:number;
  governingCandidateId:string; governingPricingId:string; governingOperation:string;
  coveredProbability:number;
  coveredCandidates:{candidateId:string;probability:number;pricingId:string;totalAmount:number}[];
}
export type BoilerMaximumPriceResult =
  | {status:'priced';price:BoilerMaximumPrice}
  | {status:'pricing_missing';candidateIds:string[]}
  | {status:'onsite_required';candidateIds:string[]};

const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const amount=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=9999999?value:null;

export function pricingCoverage(assessments:{candidateId:string;probability:number}[]){
  const ranked=[...assessments].filter(item=>item.probability>0)
    .sort((a,b)=>b.probability-a.probability||a.candidateId.localeCompare(b.candidateId));
  const chosen:typeof ranked=[];let covered=0;
  for(const item of ranked){
    if(item.probability<MAX_PRICE_MIN_CANDIDATE_PROBABILITY&&covered>=MAX_PRICE_MIN_COVERED_PROBABILITY)break;
    chosen.push(item);covered+=item.probability;
  }
  return chosen;
}

// One price row to its worst-case components, or the reason it cannot be used.
export function maximumForRow(row:BoilerPrice|null):{labor:number;part:number;fee:number;total:number}|'missing'|'onsite' {
  if(!row)return 'missing';
  if(row.pricing_mode==='onsite_required')return 'onsite';
  if(!['fixed','range','scenario_range'].includes(row.pricing_mode)||row.currency!=='TRY')return 'missing';
  const labor=amount(row.labor_price_max??row.labor_price_min);
  if(labor===null)return 'missing';
  const partValue=row.part_price_max??row.part_price_min;
  if(row.part_required===true&&amount(partValue)===null)return 'missing';
  const part=partValue===null||partValue===undefined?0:amount(partValue);
  if(part===null)return 'missing';
  const fee=row.service_fee===null||row.service_fee===undefined?0:amount(row.service_fee);
  if(fee===null)return 'missing';
  const total=round(labor+part+fee);
  return total>0?{labor:round(labor),part:round(part),fee:round(fee),total}:'missing';
}

export function boilerMaximumPrice(coverage:{candidateId:string;probability:number}[],
  prices:Map<string,BoilerPrice|null>):BoilerMaximumPriceResult|null {
  if(!coverage.length)return null;
  const missing:string[]=[],onsite:string[]=[];
  const rows=coverage.map(item=>({item,row:prices.get(item.candidateId)??null,value:maximumForRow(prices.get(item.candidateId)??null)}));
  for(const {item,value} of rows){if(value==='missing')missing.push(item.candidateId);if(value==='onsite')onsite.push(item.candidateId);}
  if(onsite.length)return {status:'onsite_required',candidateIds:onsite};
  if(missing.length)return {status:'pricing_missing',candidateIds:missing};
  const priced=rows as {item:typeof coverage[number];row:BoilerPrice;value:{labor:number;part:number;fee:number;total:number}}[];
  const governing=priced.reduce((best,next)=>next.value.total>best.value.total?next:best);
  const coveredProbability=round(coverage.reduce((sum,item)=>sum+item.probability,0));
  return {status:'priced',price:{version:1,basis:'max_over_plausible_candidates',currency:'TRY',
    subtotal:round(governing.value.total-governing.value.fee),serviceFee:governing.value.fee,totalAmount:governing.value.total,
    laborMax:governing.value.labor,partMax:governing.value.part,
    governingCandidateId:governing.item.candidateId,governingPricingId:governing.row.id,
    governingOperation:governing.row.operation_name,coveredProbability,
    coveredCandidates:priced.map(({item,row,value})=>({candidateId:item.candidateId,probability:item.probability,
      pricingId:row.id,totalAmount:value.total}))}};
}

// Re-validates a signed maximum price before it becomes an accepted quote amount.
export function validBoilerMaximumPrice(value:unknown):value is BoilerMaximumPrice {
  if(!value||typeof value!=='object')return false;
  const v=value as BoilerMaximumPrice;
  const ok=(n:unknown)=>amount(n)!==null;
  return v.version===1&&v.basis==='max_over_plausible_candidates'&&v.currency==='TRY'&&
    ok(v.subtotal)&&ok(v.serviceFee)&&ok(v.totalAmount)&&v.totalAmount>0&&
    Math.abs(round(v.subtotal+v.serviceFee)-v.totalAmount)<0.005&&
    typeof v.governingCandidateId==='string'&&typeof v.governingPricingId==='string'&&
    typeof v.coveredProbability==='number'&&v.coveredProbability>=Math.min(MAX_PRICE_MIN_COVERED_PROBABILITY,100)-0.01&&
    Array.isArray(v.coveredCandidates)&&v.coveredCandidates.length>0&&
    v.coveredCandidates.every(c=>typeof c?.candidateId==='string'&&typeof c.pricingId==='string'&&ok(c.totalAmount)&&c.totalAmount<=v.totalAmount)&&
    v.coveredCandidates.some(c=>c.candidateId===v.governingCandidateId&&c.totalAmount===v.totalAmount);
}

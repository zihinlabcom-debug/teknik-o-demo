#!/usr/bin/env node
// T152 — boiler repair-pricing package builder. It NEVER invents prices: it only validates a CSV that the business
// fills in (pricing-template.csv headers) and turns it into a data-only, target-guarded, rerunnable SQL package.
// Usage: node build-pricing.mjs <filled.csv> <out.sql>
// Refuses: unknown header, empty/negative/inverted amounts, non-TRY, unknown pricing_mode, part_required without a part
// price, labor missing, duplicate candidate_key, invalid dates. Missing candidate keys are refused by the SQL itself.
import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
export const HEADER=['candidate_key','operation_name','pricing_mode','labor_price_min','labor_price_max','part_required','part_name','part_price_min','part_price_max','service_fee','valid_from','valid_until','source_note'];
const MODES=new Set(['fixed','range','scenario_range','onsite_required']);
export class PricingRefusal extends Error{constructor(line,msg){super(`T152_PRICING_REFUSED line ${line}: ${msg}`);}}
function cells(line){const out=[];let cur='',q=false;for(let i=0;i<line.length;i++){const ch=line[i];
  if(q){if(ch==='"'&&line[i+1]==='"'){cur+='"';i++;}else if(ch==='"')q=false;else cur+=ch;}
  else if(ch==='"')q=true;else if(ch===','){out.push(cur);cur='';}else cur+=ch;}out.push(cur);return out;}
const num=(v,line,name,{required=false}={})=>{if(v===''){if(required)throw new PricingRefusal(line,`${name} is required`);return null;}
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(v))throw new PricingRefusal(line,`${name} must be a non-negative amount with at most 2 decimals`);return Number(v);};
const date=(v,line,name)=>{if(v==='')return null;if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v)))throw new PricingRefusal(line,`${name} must be YYYY-MM-DD`);return v;};
export function parsePricing(text){
  const lines=text.replace(/^﻿/,'').replace(/\r\n/g,'\n').split('\n').filter(l=>l.trim()!=='');
  if(!lines.length||cells(lines[0]).join(',')!==HEADER.join(','))throw new PricingRefusal(1,'header must equal pricing-template.csv');
  const seen=new Set();
  return lines.slice(1).map((l,i)=>{const line=i+2,c=cells(l);if(c.length!==HEADER.length)throw new PricingRefusal(line,`expected ${HEADER.length} columns`);
    const r=Object.fromEntries(HEADER.map((h,j)=>[h,c[j].trim()]));
    if(!/^[A-Za-z0-9_.:-]{1,200}$/.test(r.candidate_key))throw new PricingRefusal(line,'candidate_key invalid');
    if(seen.has(r.candidate_key))throw new PricingRefusal(line,'duplicate candidate_key (one current rule per candidate)');seen.add(r.candidate_key);
    if(!r.operation_name||r.operation_name.length>200)throw new PricingRefusal(line,'operation_name required');
    if(!MODES.has(r.pricing_mode))throw new PricingRefusal(line,'pricing_mode invalid');
    const onsite=r.pricing_mode==='onsite_required';
    const v={candidate_key:r.candidate_key,operation_name:r.operation_name,pricing_mode:r.pricing_mode,
      labor_price_min:num(r.labor_price_min,line,'labor_price_min'),labor_price_max:num(r.labor_price_max,line,'labor_price_max',{required:!onsite}),
      part_required:r.part_required===''?null:r.part_required==='true'?true:r.part_required==='false'?false:(()=>{throw new PricingRefusal(line,'part_required must be true/false/empty');})(),
      part_name:r.part_name||null,part_price_min:num(r.part_price_min,line,'part_price_min'),part_price_max:num(r.part_price_max,line,'part_price_max'),
      service_fee:num(r.service_fee,line,'service_fee'),valid_from:date(r.valid_from,line,'valid_from'),valid_until:date(r.valid_until,line,'valid_until'),
      source_note:r.source_note};
    if(!v.source_note)throw new PricingRefusal(line,'source_note (who approved the price, when) is required');
    if(v.labor_price_min!==null&&v.labor_price_max!==null&&v.labor_price_min>v.labor_price_max)throw new PricingRefusal(line,'labor min > max');
    if(v.part_price_min!==null&&v.part_price_max!==null&&v.part_price_min>v.part_price_max)throw new PricingRefusal(line,'part min > max');
    if(v.part_required===true&&v.part_price_max===null&&!onsite)throw new PricingRefusal(line,'part_required needs part_price_max');
    if(v.valid_from&&v.valid_until&&v.valid_from>v.valid_until)throw new PricingRefusal(line,'valid_from > valid_until');
    if(!onsite&&(v.labor_price_max??0)+(v.part_price_max??0)+(v.service_fee??0)<=0)throw new PricingRefusal(line,'total maximum must be > 0');
    return v;});
}
const lit=v=>v===null?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${String(v).replace(/'/g,"''")}'`;
export function buildPricingSql(rows,{sourceSha}){
  const values=rows.map(r=>`(${[r.candidate_key,r.operation_name,r.pricing_mode,r.labor_price_min,r.labor_price_max,r.part_required,r.part_name,r.part_price_min,r.part_price_max,r.service_fee,r.valid_from,r.valid_until,r.source_note].map(lit).join(',')})`).join(',\n');
  return `-- T152 BOILER REPAIR PRICING PACKAGE — generated by build-pricing.mjs from a business-approved CSV (sha256 ${sourceSha}).
-- Data only. Target: Hosted TEST line only. Separate explicit approval required. Rerunnable: identical rows are skipped.
begin;
set local lock_timeout='5s';
create temp table t152_pricing_in(candidate_key text,operation_name text,pricing_mode text,labor_price_min numeric,labor_price_max numeric,
  part_required boolean,part_name text,part_price_min numeric,part_price_max numeric,service_fee numeric,valid_from date,valid_until date,source_note text) on commit drop;
insert into t152_pricing_in values
${values};
do $t152_pricing$
declare v_missing text; v_conflict text;
begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T152_PRICING_REFUSED: target is not the Hosted TEST line';end if;
  select string_agg(i.candidate_key,',') into v_missing from t152_pricing_in i
   where not exists(select 1 from public.boiler_fault_candidates c where c.candidate_key=i.candidate_key and c.is_active and c.verification_status='verified');
  if v_missing is not null then raise exception 'T152_PRICING_REFUSED: unknown or unverified candidate_key: %',left(v_missing,500);end if;
  select string_agg(i.candidate_key,',') into v_conflict from t152_pricing_in i join public.boiler_fault_candidates c on c.candidate_key=i.candidate_key
   join public.boiler_repair_pricing p on p.candidate_id=c.id and p.is_active
   where (p.operation_name,p.pricing_mode,p.labor_price_min,p.labor_price_max,p.part_required,p.part_name,p.part_price_min,p.part_price_max,p.service_fee,p.valid_from,p.valid_until)
     is distinct from (i.operation_name,i.pricing_mode,i.labor_price_min,i.labor_price_max,i.part_required,i.part_name,i.part_price_min,i.part_price_max,i.service_fee,i.valid_from,i.valid_until);
  if v_conflict is not null then raise exception 'T152_PRICING_CONFLICT: an active, different rule exists for %; retire it explicitly first',left(v_conflict,500);end if;
end
$t152_pricing$;
insert into public.boiler_repair_pricing(candidate_id,operation_name,pricing_mode,currency,labor_price_min,labor_price_max,part_required,part_name,
  part_price_min,part_price_max,service_fee,valid_from,valid_until,source_type,source_note,is_active)
select c.id,i.operation_name,i.pricing_mode,'TRY',i.labor_price_min,i.labor_price_max,i.part_required,i.part_name,i.part_price_min,i.part_price_max,
  i.service_fee,i.valid_from,i.valid_until,'t152_business_approved_csv',i.source_note,true
from t152_pricing_in i join public.boiler_fault_candidates c on c.candidate_key=i.candidate_key
where not exists(select 1 from public.boiler_repair_pricing p where p.candidate_id=c.id and p.is_active);
commit;
`;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [src,out]=process.argv.slice(2);if(!src||!out){console.error('usage: build-pricing.mjs <filled.csv> <out.sql>');process.exit(1);}
  const text=fs.readFileSync(src,'utf8');const rows=parsePricing(text);
  if(!rows.length){console.error('T152_PRICING_REFUSED: no price rows; nothing is generated (prices are never invented)');process.exit(2);}
  fs.writeFileSync(out,buildPricingSql(rows,{sourceSha:crypto.createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex')}));
  console.log(`${rows.length} rules -> ${out}`);
}

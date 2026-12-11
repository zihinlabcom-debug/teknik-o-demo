// LOCAL MODE ONLY: synthetic test actors inside the isolated, network-less T145 container.
// Never used against Supabase TEST (live mode uses existing is_test accounts by id).
import {randomUUID} from 'node:crypto';
import {psql,CONTAINER,DOCKER} from '../t145-app-finance/pg-bridge.mjs';
import {execFileSync} from 'node:child_process';

export function setupLocalActors(runId){
  const net=execFileSync(DOCKER,['inspect',CONTAINER,'--format','{{.HostConfig.NetworkMode}}|{{json .NetworkSettings.Ports}}'],{encoding:'utf8'}).trim();
  if(net!=='none|{}')throw new Error(`t146_local_container_not_isolated:${net}`);
  const ids={customer:randomUUID(),customer2:randomUUID(),technician:randomUUID(),admin:randomUUID()};
  const tag=runId.slice(-6);
  const sql=`
begin;
insert into auth.users(id,email,email_confirmed_at)values
 ('${ids.customer}','t146c-${tag}@example.test',now()),('${ids.customer2}','t146d-${tag}@example.test',now()),
 ('${ids.technician}','t146t-${tag}@example.test',now()),('${ids.admin}','t146a-${tag}@example.test',now());
insert into public.users(id,name,role,is_active,is_test,phone,email)values
 ('${ids.customer}','T146 Test Musteri','customer',true,true,'5550000146','t146c-${tag}@example.test'),
 ('${ids.customer2}','T146 Test Musteri Iki','customer',true,true,'5550000147','t146d-${tag}@example.test'),
 ('${ids.technician}','T146 Test Usta','technician',true,true,null,null),
 ('${ids.admin}','T146 Test Admin','admin',true,true,null,null);
insert into public.customer_profiles(user_id)values('${ids.customer}'),('${ids.customer2}') on conflict(user_id) do nothing;
insert into public.customer_addresses(customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
 select u,'Adres 1','T146 isolated address line',x.id,d.id,true,1 from unnest(array['${ids.customer}'::uuid,'${ids.customer2}'::uuid]) u,
 lateral (select x.id,d.id from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1) as x(id,did)
 join public.districts d on d.id=x.did;
insert into public.technician_profiles(user_id,approval_status,is_available)values('${ids.technician}','approved',true) on conflict(user_id) do update set approval_status='approved',is_available=true;
insert into public.technician_service_categories(technician_id,category_id,approval_status)
 select '${ids.technician}',id,'approved' from public.service_categories where code='painting';
insert into public.technician_service_areas(technician_id,city_id)select '${ids.technician}',id from public.cities order by id limit 1;
update public.technician_service_categories set approval_status='approved' where technician_id='${ids.technician}';
commit;`;
  const r=psql(sql,{role:null});
  if(r.error)throw new Error(`t146_local_setup_failed:${r.error.message}`);
  return ids;
}

/** LOCAL ONLY: synthetic evidence metadata row (no storage object) for admin decisions in the isolated container. */
export function insertLocalEvidence(ownerId,uploaderId,column='additional_cost_request_id'){
  const ok=/^[0-9a-f-]{36}$/;if(!ok.test(ownerId)||!ok.test(uploaderId))throw new Error('t146_local_evidence_bad_id');
  if(!['additional_cost_request_id','complaint_id'].includes(column))throw new Error('t146_local_evidence_bad_column');
  const id=randomUUID();
  const r=psql(`insert into public.service_case_evidence(id,${column},uploader_user_id,evidence_kind,storage_path,original_file_name,mime_type,byte_size)
 values('${id}','${ownerId}','${uploaderId}','photo','stage10/${uploaderId}/t146-${id}.jpg','t146-local.jpg','image/jpeg',1024);`,{role:null});
  if(r.error)throw new Error(`t146_local_evidence_failed:${r.error.message}`);
  return id;
}

/** LOCAL ONLY: expire this run's still-broadcasting dispatches so shared synthetic technicians
 *  (3-open-offer limit) stay available for other local suites such as T145. */
export function releaseLocalOffers(requestIds){
  const ok=/^[0-9a-f-]{36}$/;const ids=requestIds.filter(x=>ok.test(x));if(!ids.length)return {dispatches:0};
  const list=ids.map(x=>`'${x}'`).join(',');
  const r=psql(`with d as (select id from public.service_dispatches where status='broadcasting' and service_request_id in (${list})),
 c as (update public.service_dispatch_candidates set status='expired',responded_at=clock_timestamp(),updated_at=clock_timestamp() where dispatch_id in (select id from d) and status='offered' returning 1),
 x as (update public.service_dispatches set status='expired' where id in (select id from d) returning 1)
 select (select count(*) from x);`,{role:null});
  if(r.error)throw new Error(`t146_local_release_failed:${r.error.message}`);
  return {dispatches:Number(r.out.split('\n').pop())||0};
}

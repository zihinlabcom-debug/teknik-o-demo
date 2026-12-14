// Minimal PostgREST stand-in over `docker exec psql` into the isolated, network-less
// T144 container. Every call is its own transaction executed as `service_role`, which is
// what the service-role Supabase client does in production.
import {execFileSync} from 'node:child_process';
import {T154_CONTAINER,useT154Target,assertT154Target} from '../t154-finance-target.mjs';

export const DOCKER=process.env.T145_DOCKER??'D:\\DockerDesktop-T111\\app\\resources\\bin\\docker.exe';
export const CONTAINER=useT154Target?T154_CONTAINER:(process.env.T145_CONTAINER??'hizmetpey-t145-final-20261210');
if(useT154Target)assertT154Target(DOCKER);
else if(!['hizmetpey-t145-final-20261210','hizmetpey-t145-fix-verify-20261210'].includes(CONTAINER))throw new Error('t145_unexpected_container');

const quote=v=>`'${String(v).replace(/'/g,"''")}'`;
const ident=v=>{if(!/^[a-z_][a-z0-9_]*$/.test(v))throw new Error(`t145_bad_identifier:${v}`);return `"${v}"`;};

export function psql(sql,{role='service_role'}={}){
  const script=`\\set ON_ERROR_STOP on\n${role?`set role ${role};\n`:''}${sql}\n`;
  try{
    const out=execFileSync(DOCKER,['exec','-i',CONTAINER,'psql','-X','-q','-At','-U','supabase_admin','-d','postgres'],
      {input:script,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:16*1024*1024});
    return {out:out.replace(/\r/g,'').trim(),error:null};
  }catch(e){
    const msg=String(e.stderr??e.message).split('\n').find(l=>l.includes('ERROR:'))??String(e.stderr??e.message);
    return {out:'',error:{message:msg.replace(/^.*ERROR:\s*/,'').trim()}};
  }
}
export function sqlJson(sql,opts){
  const r=psql(sql,opts);
  if(r.error)throw new Error(r.error.message);
  return r.out===''?null:JSON.parse(r.out.split('\n').pop());
}

const meta=new Map();
function signature(name){
  if(!meta.has(name)){
    const rows=sqlJson(`select coalesce(json_agg(json_build_object('ret',p.prorettype::regtype::text,'set',p.proretset,
      'names',coalesce(p.proargnames,'{}'),'types',(select coalesce(json_agg(format_type(t,null) order by o),'[]') from unnest(p.proargtypes) with ordinality u(t,o)),
      'nargs',p.pronargs,'ndef',p.pronargdefaults)),'[]') from pg_proc p
      where p.pronamespace='public'::regnamespace and p.proname=${quote(name)}`,{role:null});
    meta.set(name,rows);
  }
  return meta.get(name);
}
function literal(value,type){
  if(value===null||value===undefined)return `NULL::${type}`;
  if(type.endsWith('[]')){
    if(!Array.isArray(value))throw new Error('t145_array_expected');
    return value.length?`ARRAY[${value.map(v=>quote(v)).join(',')}]::${type}`:`'{}'::${type}`;
  }
  if(typeof value==='object')return `${quote(JSON.stringify(value))}::${type}`;
  return `${quote(value)}::${type}`;
}

export function createBridge(log=[]){
  function rpc(name,args={}){
    const keys=Object.keys(args);
    const candidates=signature(name).filter(s=>keys.every(k=>s.names.includes(k))&&s.nargs-s.ndef<=keys.length);
    if(candidates.length!==1){
      log.push({kind:'rpc',name,args,error:'no_unique_overload'});
      return Promise.resolve({data:null,error:{message:`Could not find the function public.${name} (t145 bridge)`}});
    }
    const s=candidates[0];
    const call=`public.${ident(name)}(${keys.map(k=>`${ident(k)}=>${literal(args[k],s.types[s.names.indexOf(k)])}`).join(',')})`;
    const sql=s.ret==='void'?`select count(*) from (select ${call}) x;select 'null';`
      :s.set?`select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from ${call} r;`:`select to_jsonb(${call});`;
    const r=psql(sql);
    const data=r.error?null:(r.out===''?null:JSON.parse(r.out.split('\n').pop()));
    log.push({kind:'rpc',name,args,error:r.error?.message??null});
    return Promise.resolve({data,error:r.error});
  }
  function from(table){
    const q={cols:'*',where:[],order:[],limit:null};
    const run=mode=>{
      const cols=q.cols==='*'?'*':q.cols.split(',').map(c=>ident(c.trim())).join(',');
      const sql=`select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select ${cols} from public.${ident(table)}`+
        (q.where.length?` where ${q.where.join(' and ')}`:'')+(q.order.length?` order by ${q.order.join(',')}`:'')+
        (q.limit?` limit ${q.limit}`:'')+`) x;`;
      const r=psql(sql);log.push({kind:'select',table,error:r.error?.message??null});
      if(r.error)return {data:null,error:r.error};
      const rows=JSON.parse(r.out||'[]');
      if(mode==='many')return {data:rows,error:null};
      if(rows.length>1)return {data:null,error:{message:'multiple rows'}};
      if(mode==='single'&&rows.length!==1)return {data:null,error:{message:'no rows'}};
      return {data:rows[0]??null,error:null};
    };
    const b={
      select(c='*'){q.cols=c;return b;},
      eq(c,v){q.where.push(`${ident(c)}=${quote(v)}`);return b;},
      in(c,vs){q.where.push(vs.length?`${ident(c)} in (${vs.map(quote).join(',')})`:'false');return b;},
      order(c,o={}){q.order.push(`${ident(c)} ${o.ascending===false?'desc':'asc'}`);return b;},
      limit(n){q.limit=Number(n);return b;},
      maybeSingle(){return Promise.resolve(run('maybe'));},
      single(){return Promise.resolve(run('single'));},
      then(res,rej){return Promise.resolve(run('many')).then(res,rej);},
    };
    return b;
  }
  return {rpc,from,log};
}

// T154: bring a network-less replica (t154-g1-base:tmp) up to the TEST history recorded in supabase/hosted-test/history.
// Refuses any container that is not one of the disposable test names or that has a network.
import {execFileSync as run} from 'node:child_process';import fs from 'node:fs';
const c=process.argv[2];if(!/^hizmetpey-t1(51-g7-08[0-9]+|51-r2codex|54-g1-finance)$/.test(c))throw Error('container');
if(run('docker',['inspect','-f','{{.HostConfig.NetworkMode}}',c]).toString().trim()!=='none')throw Error();
const sql=(input,user='supabase_admin')=>run('docker',['exec','-i',c,'psql','-X','-Atq','-U',user,'-d','postgres','-v','ON_ERROR_STOP=1'],{input,stdio:['pipe','pipe','inherit']}).toString().trim();
const dir='supabase/hosted-test/history/';
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json')&&f.slice(0,14)>sql('select max(version) from supabase_migrations.schema_migrations;')).sort()){
const a=JSON.parse(fs.readFileSync(dir+f));console.log(f);sql('begin;'+a.join(';\n')+';commit;','postgres');sql("insert into supabase_migrations.schema_migrations(version,name,statements) values('"+f.slice(0,14)+"','"+f.slice(15,-5)+"',array["+a.map(s=>"'"+s.replaceAll("'","''")+"'").join(',')+"]);")}

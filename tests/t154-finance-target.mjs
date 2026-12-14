// T154 G1 — single, verified selection of the local finance test database for node suites.
// Default: the historical per-task containers (unchanged). With T154_FINANCE_TARGET=1 the suites run against the
// current-schema replica `hizmetpey-t154-g1-finance` (output/t154-g1/finance-target.sh), which must be running,
// network-less (NetworkMode none), without published ports and labelled hizmetpey.task=t154-g1.
import {execFileSync} from 'node:child_process';
export const T154_CONTAINER='hizmetpey-t154-g1-finance';
export const useT154Target=process.env.T154_FINANCE_TARGET==='1';
export function assertT154Target(docker,connection=[]){
  const [c]=JSON.parse(execFileSync(docker,[...connection,'inspect',T154_CONTAINER],{encoding:'utf8'}));
  if(!c?.State?.Running||c.HostConfig?.NetworkMode!=='none'||Object.keys(c.HostConfig?.PortBindings??{}).length
    ||Object.keys(c.NetworkSettings?.Ports??{}).some(p=>(c.NetworkSettings.Ports[p]??[]).length)
    ||c.Config?.Labels?.['hizmetpey.task']!=='t154-g1')throw new Error('Unsafe T154 finance test target');
}

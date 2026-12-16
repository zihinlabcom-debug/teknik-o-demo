type Issue={id:string;code:string;created_at:string};
export function G3Review({issues,now}:{issues:Issue[];now:number}){
 const open=issues.flatMap(issue=>{
  const first=Date.parse(issue.created_at);
  const elapsed=now-first;
  const critical=/^(marketplace_payout_mismatch|iyzico_(amount_mismatch|duplicate_charge))$/.test(issue.code);
  const uncertain=/^iyzico_(authorize|capture|direct_charge|cancel|refund|payout)_(unknown|persistence_failed)$/.test(issue.code);
  if(!critical&&(!uncertain||!Number.isFinite(elapsed)||elapsed<600000))return [];
  return [{...issue,first,critical:critical||elapsed>=900000}];
 });
 return <section aria-label="Ödeme doğrulama kuyruğu">
  <h2>İnceleme bekleyen işlemler ({open.length})</h2>
  {open.length>0&&<table><thead><tr><th>Kayıt</th><th>Açılış (TSİ)</th><th>Durum</th><th>Öncelik</th></tr></thead>
  <tbody>{open.map(e=><tr key={e.id}><td>{e.id.slice(0,8)}</td>
  <td>{new Date(e.first).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</td>
  <td>{e.code}</td><td>{e.critical?'Kritik':'İnceleme'}</td></tr>)}</tbody></table>}
 </section>;
}

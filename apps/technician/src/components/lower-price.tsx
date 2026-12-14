'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';

export function LowerPrice({job}:{job:string}){
 const [pending,setPending]=useState(false),[error,setError]=useState('');
 const router=useRouter();
 return <details className="rounded-xl border p-4"><summary>Daha düşük bedelle tamamla</summary>
 <p>Onaylı bedelden düşük tutarı girin. Müşterinin 24 saatlik inceleme hakkı korunur. Sonradan ek maliyet istenemez.</p>
 <form className="grid gap-3" onSubmit={async e=>{
  e.preventDefault();
  if(pending||!confirm('Bu bedelle iş tamamlama bildirimi gönderilsin mi?'))return;
  const data=Object.fromEntries(new FormData(e.currentTarget));
  setPending(true);setError('');
  try{
   const res=await fetch('/api/operations/jobs/'+job+'/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   if(!res.ok){setError((await res.json()).error||'Bildirim gönderilemedi.');return;}
   router.refresh();
  }catch{setError('Sonuç alınamadı. Tekrar denemeden önce sayfayı yenileyin.');}
  finally{setPending(false);}
 }}>
 <label>Nihai bedel (TL) <input required name="finalAmount" inputMode="decimal" className="border p-2"/></label>
 <label>Gerekçe <textarea required name="reason" minLength={10} maxLength={1000} className="w-full border p-2"/></label>
 <button disabled={pending} className="rounded-lg bg-slate-900 p-3 text-white">Bu bedelle işi tamamla</button>
 {error&&<p role="alert">{error}</p>}</form></details>;
}

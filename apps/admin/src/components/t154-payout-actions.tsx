'use client';

import {useId,useState} from 'react';
import {useRouter} from 'next/navigation';

type Action='retry_now'|'resolve_issue'|'release_for_replan';
const LABELS:Record<Action,string>={retry_now:'Şimdi yeniden dene',resolve_issue:'Kaydı çözüldü olarak kapat',
  release_for_replan:'İncelendi, yeniden planlamaya bırak'};

/** One audited intervention. The reason (20–2000 characters) and a per-form idempotency key are always sent. */
export function PayoutAdminAction({action,targetId}:{action:Action;targetId:string}){
  const router=useRouter();
  const fieldId=useId();
  const [idempotencyKey]=useState(()=>crypto.randomUUID());
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState<{text:string;error:boolean}|null>(null);
  async function submit(form:FormData){
    setBusy(true);setFeedback(null);
    try{
      const response=await fetch('/api/admin/t154/payouts',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,targetId,reason:String(form.get('reason')??''),idempotencyKey})});
      const data=await response.json().catch(()=>({}));
      setFeedback({text:response.ok?'İşlem kaydedildi.':data.error??'İşlem tamamlanamadı.',error:!response.ok});
      if(response.ok)router.refresh();
    }catch{setFeedback({text:'İşlem tamamlanamadı.',error:true});}
    finally{setBusy(false);}
  }
  return <form action={submit} aria-busy={busy} className="mt-2">
    <fieldset disabled={busy} className="grid gap-2">
      <legend className="sr-only">{LABELS[action]}</legend>
      <label htmlFor={`${fieldId}-reason`} className="grid gap-1 text-xs font-semibold text-slate-700">
        Gerekçe <span className="text-[#A94D18]">(zorunlu, en az 20 karakter)</span>
        <textarea id={`${fieldId}-reason`} name="reason" required minLength={20} maxLength={2000} rows={2}
          className="rounded-xl border border-slate-300 p-2 font-normal text-slate-900"/>
      </label>
      <button type="submit" className="justify-self-start rounded-xl bg-[#082B4C] px-3 py-2 text-xs font-bold text-white disabled:opacity-60">{LABELS[action]}</button>
    </fieldset>
    {feedback&&<p role={feedback.error?'alert':'status'} className={`mt-1 text-xs ${feedback.error?'text-red-700':'text-emerald-700'}`}>{feedback.text}</p>}
  </form>;
}

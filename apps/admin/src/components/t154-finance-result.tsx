'use client';
// T154 G10: the result banner belongs to one submission. It disappears as soon as any finance form is submitted,
// its one-time nonce is removed from the address bar (reload and Back show no stale result), and a submit button
// cannot be pressed twice while its request is running.
import {useEffect,useState,type ReactNode} from 'react';
import {useFormStatus} from 'react-dom';

export function FinanceResultBanner({tone,children}:{tone:'ok'|'refused'|'info';children:ReactNode}){
 const [state,setState]=useState<'shown'|'pending'>('shown');
 useEffect(()=>{
  const url=new URL(window.location.href);
  if(url.searchParams.has('n')){url.searchParams.delete('n');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);}
  const onSubmit=()=>setState('pending');
  document.addEventListener('submit',onSubmit,true);
  return ()=>document.removeEventListener('submit',onSubmit,true);
 },[]);
 if(state==='pending')return <p id="sonuc" role="status" aria-live="polite">İşlem gönderildi, sonuç bekleniyor…</p>;
 return <p id="sonuc" role={tone==='refused'?'alert':'status'} aria-live="polite" data-tone={tone}
  className={tone==='refused'?'rounded-lg border border-red-300 bg-red-50 p-3':tone==='ok'?'rounded-lg border border-emerald-300 bg-emerald-50 p-3':'rounded-lg border border-slate-300 bg-slate-50 p-3'}>{children}</p>;
}

export function FinanceSubmit({name,value,children}:{name?:string;value?:string;children:ReactNode}){
 const {pending}=useFormStatus();
 return <button name={name} value={value} disabled={pending} aria-disabled={pending}>{pending?'İşleniyor…':children}</button>;
}

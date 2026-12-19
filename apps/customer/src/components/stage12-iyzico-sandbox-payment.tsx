'use client';
import {useState,useRef,useEffect} from 'react';import {ActiveTime,waitMode} from '../lib/finance/iyzico/g3-wait';import {useRouter} from 'next/navigation';
type Phase='ready'|'working'|'distributed'|'declined'|'review'|'secured'|'exhausted';
// T154 G1 / A02: a verified bank decline keeps the card form open for a new attempt (same or another card).
const DECLINED_MESSAGE='Kartınız banka tarafından reddedildi; ödeme alınmadı. Aynı kartla yeniden deneyebilir veya farklı bir kart kullanabilirsiniz.';
const ADDITIONAL_DECLINED_MESSAGE='Ek ödemeniz banka tarafından reddedildi; ödeme alınmadı. Aynı veya farklı bir kartla yeniden deneyebilirsiniz (toplam 3 deneme hakkı).';
// G13 §5: same wording as the server's 409 refusal (IyzicoAttemptsExhaustedError).
const ADDITIONAL_EXHAUSTED_MESSAGE='Ek ödeme için üç deneme hakkı kullanıldı. Ana hizmetiniz iptal edilmedi; ek ödeme beklemede ve ustanız bilgilendirildi.';
type Result={outcome?:string;coreApplied?:boolean;distributionStarted?:boolean;reconciliationRequired?:boolean;error?:string};
export function Stage12IyzicoSandboxPayment({intentId,purpose='initial',initialReview=false,threeDSActive=false,attemptsExhausted=false}:{intentId:string;purpose?:'initial'|'additional';initialReview?:boolean;threeDSActive?:boolean;attemptsExhausted?:boolean}){
  const router=useRouter();
  const exhaustedAtLoad=attemptsExhausted&&purpose==='additional'&&!initialReview;
  const [phase,setPhase]=useState<Phase>(initialReview?'review':exhaustedAtLoad?'exhausted':'ready'),
    [message,setMessage]=useState<string|null>(exhaustedAtLoad?ADDITIONAL_EXHAUSTED_MESSAGE:null);
  // The page re-reads the settled declines after each attempt (router.refresh); the third decline closes the form.
  useEffect(()=>{
    if(!attemptsExhausted||purpose!=='additional')return;
    setPhase(p=>p==='ready'||p==='declined'?'exhausted':p);
    setMessage(m=>m===null||m===ADDITIONAL_DECLINED_MESSAGE?ADDITIONAL_EXHAUSTED_MESSAGE:m);
  },[attemptsExhausted,purpose]);
  const [card,setCard]=useState({cardHolderName:'',cardNumber:'',expireMonth:'',expireYear:'',cvc:''});
  const clock=useRef<ActiveTime|null>(null),inflight=useRef(false);
  const [canLeave,setLeave]=useState(false);
  const leave=()=>{setPhase('review');setMessage('Ödeme doğrulanıyor');setLeave(false)};
  useEffect(()=>{
    if(phase!=='working')return;
    if(threeDSActive)setLeave(false);
    const timer=clock.current??new ActiveTime(performance.now());
    clock.current=timer;
    timer.pause(threeDSActive,performance.now());
    const interval=setInterval(()=>{
      const mode=waitMode(timer.elapsed(performance.now()));
      if(mode==='review')leave();
      else setLeave(mode==='leave'&&!threeDSActive);
    },100);
    return ()=>clearInterval(interval);
  },[phase,threeDSActive]);
  function start(){
    if(inflight.current)return false;
    inflight.current=true;clock.current=new ActiveTime(performance.now());
    setLeave(false);setPhase('working');setMessage(null);return true;
  }
  async function submit(){
    if(phase==='working'||phase==='distributed'||phase==='secured'||phase==='review'||phase==='exhausted')return;
    if(!start())return;
    try{
      const response=await fetch('/api/finance/iyzico/authorize',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({intentId,...card})});
      setCard({cardHolderName:'',cardNumber:'',expireMonth:'',expireYear:'',cvc:''});
      const body=await response.json().catch(()=>({})) as Result;
      if(response.status===202||body.reconciliationRequired){setPhase('review');setMessage('Sonuç belirsiz veya mutabakat bekliyor. Yeni provizyon göndermeyin; Durumu doğrula ile Retrieve çalıştırın.');return;}
      // T154 G1 / C06: 409 = the three additional-payment attempts are used; no further attempt is offered.
      if(response.status===409&&purpose==='additional'){setPhase('exhausted');setMessage(body.error||'Ek ödeme deneme hakkı doldu.');router.refresh();return;}
      if(response.status===400||response.status===422){setPhase('ready');setMessage(body.error||'Kart alanlarını kontrol edin.');return;}
      if(!response.ok){setPhase('review');setMessage(body.error||'Ödeme sonucu doğrulanamadı; yeniden provizyon göndermeyin.');return;}
      if(purpose==='additional'&&body.outcome==='succeeded'&&body.coreApplied===true&&!body.reconciliationRequired){setPhase('secured');setMessage('Ek tutarın doğrudan tahsilatı doğrulandı. İki tahsilat da kesinleştiğinde hizmet devam eder.');router.refresh();return;}
      if(body.outcome==='succeeded'&&body.distributionStarted){setPhase('distributed');setMessage('Sandbox provizyonu doğrulandı ve usta dağıtımı başlatıldı.');router.refresh();return;}
      if(body.outcome==='declined'){setPhase('declined');setMessage(purpose==='additional'?ADDITIONAL_DECLINED_MESSAGE:DECLINED_MESSAGE);router.refresh();return;}
      setPhase('review');setMessage('Ödeme veya dağıtım sonucu doğrulanamadı. Yeni provizyon göndermeyin.');
    }catch{setCard({cardHolderName:'',cardNumber:'',expireMonth:'',expireYear:'',cvc:''});setPhase('review');setMessage('Bağlantı sonucu belirsiz. Yeni provizyon göndermeyin; önce durumu doğrulayın.');} finally{inflight.current=false;}
  }
  async function reconcile(){
    if(phase!=='review'||threeDSActive)return;if(!start())return;
    try{const response=await fetch('/api/finance/iyzico/reconcile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({intentId})});
      const body=await response.json().catch(()=>({})) as Result;
      if(response.ok&&purpose==='additional'&&body.outcome==='succeeded'&&body.coreApplied===true&&!body.reconciliationRequired){setPhase('secured');setMessage('Ek doğrudan tahsilat sağlayıcı kaydından doğrulandı.');router.refresh();return;}
      if(response.ok&&body.outcome==='succeeded'&&body.distributionStarted&&!body.reconciliationRequired){setPhase('distributed');setMessage('Sağlayıcı kaydı doğrulandı ve usta dağıtımı başlatıldı.');router.refresh();return;}
      if(response.ok&&body.outcome==='declined'){setPhase('declined');setMessage(purpose==='additional'?ADDITIONAL_DECLINED_MESSAGE:DECLINED_MESSAGE);router.refresh();return;}
      setPhase('review');setMessage(body.error||'Sağlayıcı durumu henüz kesinleştirilemedi. Manuel inceleme gerekli.');
    }catch{setPhase('review');setMessage('Mutabakat isteği tamamlanamadı. Otomatik ödeme tekrarı yapılmadı.');} finally{inflight.current=false;}
  }
  return <section aria-label="İyzico Sandbox ödemesi" className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-sm">
    <p className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-950">Yalnız iyzico Sandbox — gerçek para kullanılmaz</p>
    {phase==='working'&&canLeave&&<button type='button' onClick={leave}>Ekrandan ayrıl</button>}
    {phase!=='distributed'&&phase!=='secured'&&phase!=='review'&&phase!=='exhausted'&&<div className="mt-3 grid grid-cols-2 gap-2">
      <input aria-label="Kart üzerindeki ad" placeholder="Kart üzerindeki ad" value={card.cardHolderName} onChange={e=>setCard({...card,cardHolderName:e.target.value})} className="col-span-2 rounded-lg border p-2 text-xs" />
      <input aria-label="Test kart numarası" inputMode="numeric" autoComplete="off" placeholder="Test kart numarası" value={card.cardNumber} onChange={e=>setCard({...card,cardNumber:e.target.value})} className="col-span-2 rounded-lg border p-2 text-xs" />
      <input aria-label="Son kullanma ayı" inputMode="numeric" placeholder="AA" value={card.expireMonth} onChange={e=>setCard({...card,expireMonth:e.target.value})} className="rounded-lg border p-2 text-xs" />
      <input aria-label="Son kullanma yılı" inputMode="numeric" placeholder="YYYY" value={card.expireYear} onChange={e=>setCard({...card,expireYear:e.target.value})} className="rounded-lg border p-2 text-xs" />
      <input aria-label="CVC" inputMode="numeric" autoComplete="off" placeholder="CVC" value={card.cvc} onChange={e=>setCard({...card,cvc:e.target.value})} className="rounded-lg border p-2 text-xs" />
      <button type="button" disabled={phase==='working'} onClick={()=>void submit()} className="min-h-11 rounded-xl bg-[#C86B32] p-2 text-xs font-bold text-white disabled:opacity-50">{phase==='working'?'İşleniyor…':purpose==='additional'?'Ek Tutarı Doğrudan Öde':'Sandbox PreAuth'}</button>
    </div>}
    {purpose==='additional'&&phase==='ready'?<p className="mt-2 text-xs text-slate-700">Bu işlem yeni bir provizyon oluşturmaz. Kartınız kaydedilmez; ek tutar için açık ödeme onayınızla doğrudan tahsilat denenir.</p>:null}
    {phase==='review'&&<button type="button" onClick={()=>void reconcile()} className="mt-3 min-h-11 rounded-xl bg-[#082B4C] px-3 py-2 text-xs font-bold text-white">Durumu doğrula</button>}
    {message&&<p role="status" aria-live="polite" className="mt-3 text-xs font-semibold text-slate-800">{message}</p>}
  </section>;
}

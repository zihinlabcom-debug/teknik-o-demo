// T154 G10: the admin finance screen shows only the result of the submission that just happened.
// A result is a code bound to a one-time nonce (cookie + URL); raw provider or database errors never reach the page.

export type RefundResultCode =
 | 'created' | 'processing' | 'completed' | 'rejected' | 'already' | 'verifying' | 'review'
 | 'second_partial' | 'exceeds' | 'fully_refunded' | 'hold' | 'stale' | 'use_full' | 'decision_exists' | 'ok' | 'error'
 | 'closed_unsent' | 'close_refused';

export const RESULT_TEXT: Record<RefundResultCode,string> = {
 created:'İade talebi oluşturuldu. Sağlayıcı işlemi sırayla başlatılacak; bu, paranın müşteriye iade edildiği anlamına gelmez.',
 processing:'İade işleniyor. Sağlayıcı sonucu henüz doğrulanmadı.',
 completed:'İade tamamlandı. İmzalı sağlayıcı sonucu ve muhasebe kaydı doğrulandı.',
 rejected:'İşlem reddedildi. Girilen bilgiler bu sipariş için geçerli değil; kayıtları kontrol edin.',
 already:'Bu iade kararı daha önce oluşturulmuş. Yeni karar veya para hareketi oluşturulmadı.',
 verifying:'İade doğrulama bekliyor. Sağlayıcı sonucu kesinleşmeden yeniden göndermeyin.',
 review:'Yönetici incelemesi gerekiyor. “Takılı iadeler · Kurtarma” bölümündeki güvenli işlemi izleyin.',
 second_partial:'Bu siparişte daha önce kısmi iade yapıldı. İkinci kısmi iadeye izin verilmiyor; yalnız kalan tutarın tamamı iade edilebilir.',
 exceeds:'İade tutarı kalan iade edilebilir bakiyeyi aşıyor.',
 fully_refunded:'Sipariş tamamen iade edilmiş. Yeni iade yapılamaz.',
 hold:'Bu siparişte çözülmemiş bir iade veya finans kilidi var. Çözülmeden yeni iade açılamaz.',
 stale:'Ekrandaki bakiye güncel değil. Sipariş iade durumunu yeniden açıp kontrol edin.',
 decision_exists:'Bu şikâyet için zaten bir iade kararı var (aynı anda gönderilen başka bir işlem olabilir). Yeni karar ve para hareketi oluşturulmadı.',
 use_full:'Girilen tutar kalan bakiyenin tamamı. Bu işlem için “Tamamını iade et” seçeneğini kullanın.',
 closed_unsent:'Gönderilmemiş ikinci kısmi iade kararı kapatıldı. Müşteriye para gönderilmedi, usta payı değişmedi; ilk kısmi iade geçerli. Para hareketi oluşmadı.',
 close_refused:'Kapatma reddedildi. Kararın hiç gönderilmediği ve payın değişmediği imzalı sağlayıcı kaydıyla doğrulanamadı veya karar bu işleme uygun değil. Hiçbir kayıt değişmedi.',
 ok:'Kayıt işlendi.',
 error:'İşlem doğrulanamadı. Yeniden göndermeden kayıtları kontrol edin.',
};

// Which results are a refusal (nothing was created) and which describe an existing refund.
export const REFUSED:ReadonlySet<RefundResultCode> = new Set(['rejected','second_partial','exceeds','fully_refunded','hold','stale','use_full','decision_exists','error','close_refused']);

// Maps a database refusal to a code. Unknown messages are a generic refusal, never shown verbatim.
export function refundErrorCode(message:string|undefined|null):RefundResultCode{
 const m=String(message??'');
 if(/second partial refund not allowed/.test(m))return 'second_partial';
 if(/payment fully refunded/.test(m))return 'fully_refunded';
 if(/refund exceeds (remaining|captured amount)/.test(m))return 'exceeds';
 if(/financial hold|G10 repair hold/.test(m))return 'hold';
 if(/stale balance/.test(m))return 'stale';
 if(/T154 decision exists/.test(m))return 'decision_exists';
 return 'rejected';
}

export type RecoveryRow={safe_action:string;customer_refunded:string;lock_reason:string|null}|null|undefined;
// Live phase of a refund decision: completed only with a booked (signed) refund.
export function decisionPhase(booked:boolean,recovery:RecoveryRow,closedUnsent=false):RefundResultCode{
 if(booked)return 'completed';
 if(closedUnsent)return 'closed_unsent';
 if(!recovery)return 'processing';
 if(['restore_share_review','legacy_review','repair_plan_required','second_partial_blocked','retry_limit_review'].includes(recovery.safe_action)||recovery.lock_reason)return 'review';
 if(recovery.customer_refunded==='unknown'||recovery.safe_action==='recheck_only'||recovery.safe_action==='automatic_booking')return 'verifying';
 return 'processing';
}

export type Flash={n:string;code:RefundResultCode;decision?:string};
const CODES=new Set(Object.keys(RESULT_TEXT));
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A flash is shown only when its nonce matches the URL nonce of this page view.
export function readFlash(raw:string|undefined,nonce:string|undefined):Flash|null{
 if(!raw||!nonce||!UUID.test(nonce))return null;
 try{
  const f=JSON.parse(raw);
  if(f?.n!==nonce||!CODES.has(f.code))return null;
  return {n:f.n,code:f.code,decision:typeof f.decision==='string'&&UUID.test(f.decision)?f.decision:undefined};
 }catch{return null;}
}
export const isUuid=(v:unknown):v is string=>typeof v==='string'&&UUID.test(v);

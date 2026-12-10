export type T142AdditionalCostState={
 id:string;
 additional_cost_id:string;
 state:string;
 decision:'accepted'|'rejected';
 admin_deadline:string|null;
 action_amount:number|string|null;
 updated_at:string;
};

export type T142AdditionalCostView={
 financeCaseId:string;
 financeState:string;
 financeDecision:'accepted'|'rejected';
 reviewDeadline:string|null;
 financeActionAmount:number|string|null;
 financeUpdatedAt:string;
 workPaused:boolean;
};

const paused=new Set(['pending_initial_capture','awaiting_additional_payment','additional_payment_failed',
 'additional_payment_unknown','awaiting_3ds','refund_review_required','admin_review',
 'pending_initial_cancel','pending_partial_capture','unknown','requires_review']);

export function t142CostView(row:T142AdditionalCostState|null|undefined):T142AdditionalCostView|null{
 if(!row)return null;
 return {financeCaseId:row.id,financeState:row.state,financeDecision:row.decision,reviewDeadline:row.admin_deadline,
  financeActionAmount:row.action_amount,financeUpdatedAt:row.updated_at,workPaused:paused.has(row.state)};
}

export function t142CostLabel(state:string|null|undefined){
 const labels:Record<string,string>={
  pending_initial_capture:'İlk provizyon tahsilatı bekleniyor',awaiting_additional_authorization:'Eski ek provizyon akışı bekleniyor',
  awaiting_additional_payment:'Ek tutar için doğrudan ödeme onayı bekleniyor',additional_payment_failed:'Ek ödeme başarısız · hizmet durduruldu',
  additional_payment_unknown:'Ek ödeme sonucu belirsiz · tekrar çekim yapılmıyor',awaiting_3ds:'3DS doğrulaması tamamlanmadı · hizmet durduruldu',
  refund_review_required:'İlk tahsilat için iade/operasyon incelemesi gerekli',ready_to_continue:'İki tahsilat doğrulandı',
  admin_review:'Yönetici incelemesinde · iş durduruldu',pending_initial_cancel:'Provizyon iptali işleniyor',pending_partial_capture:'Kısmi tahsilat işleniyor',
  resolved_customer_favour:'Provizyon iptali doğrulandı',resolved_partial_capture:'Kısmi tahsilat doğrulandı',unknown:'Ödeme sonucu belirsiz · mutabakat sürüyor',
  requires_review:'Finans işlemi manuel inceleme gerektiriyor',
 };
 return state?labels[state]??'Finans durumu güncelleniyor':null;
}

export function t142DeadlineLabel(deadline:string|null|undefined,now=Date.now()){
 if(!deadline)return null;const end=Date.parse(deadline);if(!Number.isFinite(end))return null;
 const remaining=end-now;if(remaining<=0)return 'Yönetici karar süresi doldu; otomatik müşteri lehine işlem bekleniyor.';
 const hours=Math.ceil(remaining/3_600_000),days=Math.floor(hours/24),rest=hours%24;
 return `Karar süresi: ${days?`${days} gün `:''}${rest||!days?`${rest} saat`:''} kaldı`;
}

import type {OwnOffer} from '@hizmetpey/contracts';
// Elapsed time affects presentation only. Atomic acceptance always rechecks the
// authoritative dispatch deadline, candidate, exclusion and assignment in SQL.
export function offerWindow(offer:OwnOffer|null,elapsedMs:number){
 if(!offer||!Number.isFinite(elapsedMs)||elapsedMs<0)return {canAccept:false,expired:false,remainingSeconds:null};
 const remaining=offer.expiresAt&&offer.serverNow?Date.parse(offer.expiresAt)-Date.parse(offer.serverNow)-elapsedMs:null;
 const expired=remaining!==null&&remaining<=0;
 return {canAccept:offer.canAccept&&!expired,expired,remainingSeconds:remaining===null?null:Math.max(0,Math.ceil(remaining/1000))};
}

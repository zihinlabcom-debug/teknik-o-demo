import 'server-only';
import {mobileAccount,mobileIdentity,MobileError} from './mobile-principal';
export async function readOwnSecurityStatus(){
 const actor=mobileAccount(),identity=mobileIdentity();
 if(!actor||!identity||actor.id!==identity.id)throw new MobileError(401,'invalid_session');
 if(!identity.email||!identity.email_confirmed_at||!Number.isFinite(Date.parse(identity.email_confirmed_at)))throw new MobileError(503,'security_status_unavailable');
 return {ownerId:actor.id,role:actor.role,email:identity.email,emailVerifiedAt:identity.email_confirmed_at,accountActive:actor.is_active,emailAccountReady:true,phoneAuthVerified:!!identity.phone&&!!identity.phone_confirmed_at&&Number.isFinite(Date.parse(identity.phone_confirmed_at)),smsLoginEnabled:false};
}

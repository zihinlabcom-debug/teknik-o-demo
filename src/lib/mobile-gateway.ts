import 'server-only';
import { createClient, isAuthApiError, isAuthSessionMissingError } from '@supabase/supabase-js';
import { MobileError, verifyMobile, withMobileAccount, type MobileRole, type IdentityProvider } from './mobile-principal';
export async function mobileRead(req: Request, role: MobileRole, read: () => Promise<unknown>) {
    return mobileHandle(req, role, 'GET', read);
}
// Each explicitly routed command family has its own disabled-by-default flag.
// No financial command inherits these permissions.
export async function mobileAvailabilityWrite(req: Request, write: () => Promise<unknown>) {
    return mobileHandle(req, 'technician', 'PUT', async () => {
        if (process.env.T137_MOBILE_AVAILABILITY_ENABLED !== 'true')
            throw new MobileError(503, 'mobile_write_disabled');
        return write();
    });
}
export async function mobileProfileWrite(req: Request, role: MobileRole, write: () => Promise<unknown>) {
    return mobileHandle(req, role, 'PUT', async () => {
        if (process.env.T137_MOBILE_PROFILE_ENABLED !== 'true') throw new MobileError(503, 'mobile_write_disabled');
        return write();
    });
}
export async function mobileServiceCommand(req: Request, role: MobileRole, write: () => Promise<unknown>) {
    return mobileHandle(req,role,'POST',async()=>{
        if(process.env.T137_MOBILE_LIFECYCLE_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');
        return write();
    });
}
export async function mobileAssessment(req:Request,read:()=>Promise<unknown>){
 return mobileHandle(req,'customer','POST',async()=>{
  if(process.env.T137_MOBILE_ASSESSMENT_ENABLED!=='true')throw new MobileError(503,'mobile_assessment_disabled');
  return read();
 });
}
export async function mobileStorageWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){
 return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_STORAGE_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');return write()});
}
export async function mobileSupportWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){
 return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_SUPPORT_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');return write()});
}
export async function mobileRequestWrite(req:Request,write:()=>Promise<unknown>){
 return mobileHandle(req,'customer','POST',async()=>{if(process.env.T137_MOBILE_REQUEST_ACTIONS_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');return write()});
}
export async function mobileCreateRequest(req:Request,create:()=>Promise<unknown>){
 return mobileHandle(req,'customer','POST',async()=>{if(process.env.T137_MOBILE_CREATE_REQUEST_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');return create()});
}
export async function mobileRequestLookup(req:Request,read:()=>Promise<unknown>){return mobileHandle(req,'customer','POST',read)}
export async function mobileAdditionalCostWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_ADDITIONAL_COSTS_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');return write()})}
export async function mobileCommunicationWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_SUPPORT_PREFERENCES_ENABLED!=='true')throw new MobileError(503,'support_preferences_not_installed');return write()})}
export async function mobileRatingWrite(req:Request,write:()=>Promise<unknown>){return mobileHandle(req,'customer','POST',async()=>{if(process.env.T137_MOBILE_RATINGS_ENABLED!=='true')throw new MobileError(503,'private_rating_not_installed');return write()})}
export async function mobileNotificationReadWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_READ_RECEIPTS_ENABLED!=='true')throw new MobileError(503,'notification_reads_not_installed');return write()})}
export async function mobileJobUpdateWrite(req:Request,write:()=>Promise<unknown>){return mobileHandle(req,'technician','POST',async()=>{if(process.env.T137_MOBILE_JOB_UPDATES_ENABLED!=='true')throw new MobileError(503,'job_updates_not_installed');return write()})}
export async function mobileServiceAttachmentWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_SERVICE_ATTACHMENTS_ENABLED!=='true')throw new MobileError(503,'service_attachments_not_installed');return write()})}
export async function mobileOfferDeclineWrite(req:Request,write:()=>Promise<unknown>){return mobileHandle(req,'technician','POST',async()=>{if(process.env.T137_MOBILE_OFFER_DECLINE_ENABLED!=='true')throw new MobileError(503,'offer_decline_not_installed');return write()})}
export async function mobilePhoneContactWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_PHONE_CONTACT_ENABLED!=='true'||process.env.T137_MOBILE_PHONE_PROVIDER_APPROVED!=='true')throw new MobileError(503,'phone_contact_not_configured');return write()})}
export async function mobilePushRegistrationWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',async()=>{if(process.env.T137_MOBILE_PUSH_REGISTRATION_ENABLED!=='true'||process.env.T137_MOBILE_PUSH_PROVIDER_APPROVED!=='true')throw new MobileError(503,'push_registration_not_configured');return write()})}
export async function mobilePushRevocationWrite(req:Request,role:MobileRole,write:()=>Promise<unknown>){return mobileHandle(req,role,'POST',write)}
export async function mobileSandboxPaymentWrite(req:Request,write:()=>Promise<unknown>){return mobileHandle(req,'customer','POST',async()=>{if(process.env.T137_MOBILE_FINANCE_ENABLED!=='true'||process.env.T100_SIMULATION_ONLY!=='true')throw new MobileError(503,'sandbox_payment_disabled');return write()})}
export async function mobileIyzicoSandboxWrite(req:Request,write:()=>Promise<unknown>){return mobileHandle(req,'customer','POST',async()=>{if(process.env.T137_MOBILE_FINANCE_ENABLED!=='true'||process.env.T100_SIMULATION_ONLY!=='false')throw new MobileError(503,'sandbox_provider_disabled');return write()})}
async function mobileHandle(req: Request, role: MobileRole, method: 'GET' | 'PUT' | 'POST', read: () => Promise<unknown>) {
    const headers = { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization', 'X-Content-Type-Options': 'nosniff' };
    try {
        if (req.method !== method) throw new MobileError(405, 'mobile_read_only');
        if (req.signal.aborted) throw new MobileError(503, 'request_cancelled');
        if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF !== 'codex/t112-native-mobile')
            throw new MobileError(503, 'mobile_disabled');
        // Default simulation behavior is unchanged. Official sandbox execution
        // additionally needs its own explicit opt-in and mutually exclusive flags.
        const simulation = process.env.T100_SIMULATION_ONLY==='true'&&process.env.STAGE12_IYZICO_SANDBOX_ENABLED==='false'&&process.env.T100_IYZICO_EXECUTION_ENABLED==='false';
        const sandbox = process.env.T137_MOBILE_FINANCE_ENABLED==='true'&&process.env.T100_SIMULATION_ONLY==='false'&&process.env.STAGE12_IYZICO_SANDBOX_ENABLED==='true'&&process.env.T100_IYZICO_EXECUTION_ENABLED==='true'&&process.env.STAGE12_FAKE_FINANCE_ENABLED==='false';
        if (!(process.env.VERCEL_ENV === 'preview' || process.env.VERCEL_ENV === undefined && process.env.NODE_ENV === 'development') || process.env.T113_MOBILE_READ_ENABLED !== 'true' || process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || !(simulation || sandbox))
            throw new MobileError(503, 'mobile_disabled');
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!key || !secret)
            throw new MobileError(503, 'mobile_unavailable');
        const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
        const admin = createClient(url, secret, options), userDb = (token: string) => createClient(url, key, { ...options, global: { headers: { Authorization: 'Bearer ' + token } } });
        const provider: IdentityProvider = {
            async user(token) {
                try {
                    const { data, error } = await userDb(token).auth.getUser(token);
                    if (isAuthSessionMissingError(error)) throw new MobileError(401, 'session_revoked');
                    if (error) {
                        if (isAuthApiError(error) && (error.status === 401 || ([400, 403].includes(error.status) && ['bad_jwt', 'no_authorization', 'user_not_found', 'user_banned', 'session_not_found', 'session_expired'].includes(error.code ?? '')))) {
                            const revoked = error.code === 'session_not_found' || error.code === 'session_expired';
                            throw new MobileError(401, revoked ? 'session_revoked' : 'invalid_session');
                        }
                        throw new MobileError(503, 'session_verification_unavailable');
                    }
                    if (!data?.user || typeof data.user.id !== 'string' || !data.user.id) throw new MobileError(401, 'invalid_session');
                    return data.user;
                } catch (error) {
                    if (error instanceof MobileError) throw error;
                    throw new MobileError(503, 'session_verification_unavailable');
                }
            },
            async account(id) { const { data, error } = await admin.from('users').select('id,role,is_active,is_test').eq('id', id).maybeSingle(); if (error)
                throw new MobileError(503, 'mobile_unavailable'); return data; },
            async ready(token) { const { data, error } = await userDb(token).rpc('email_account_ready'); if (error)
                throw new MobileError(503, 'mobile_unavailable'); return data === true; },

        };
        const actor = await verifyMobile(req, role, provider);
        if (req.signal.aborted) throw new MobileError(503, 'request_cancelled');
        return Response.json({ data: await withMobileAccount(actor, read) }, { headers });
    }
    catch (e) {
        const safe = e instanceof MobileError ? e : new MobileError(503, 'mobile_unavailable');
        return Response.json({ error: { code: safe.code } }, { status: safe.status, headers });
    }
}

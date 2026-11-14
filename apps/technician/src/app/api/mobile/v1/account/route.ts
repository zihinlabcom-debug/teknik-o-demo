import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {currentAccount} from '@/lib/account-supabase';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'technician',async()=>{const a=await currentAccount();return a&&{id:a.id,role:a.role,active:a.is_active}})}

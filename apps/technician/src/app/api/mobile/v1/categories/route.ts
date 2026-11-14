import {adminSupabase}from '@/lib/account-supabase';
import {mobileCategories}from '../../../../../../../../src/lib/mobile-catalog';
import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {ACTIVE_SERVICE_CATEGORIES} from '../../../../../../../customer/src/lib/service-categories';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'technician',()=>mobileCategories(adminSupabase(),ACTIVE_SERVICE_CATEGORIES))}

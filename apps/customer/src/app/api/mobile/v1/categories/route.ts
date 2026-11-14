import {adminSupabase}from '@/lib/account-supabase';
import {mobileCategories}from '../../../../../../../../src/lib/mobile-catalog';
import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {ACTIVE_SERVICE_CATEGORIES} from '../../../../../lib/service-categories';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'customer',()=>mobileCategories(adminSupabase(),ACTIVE_SERVICE_CATEGORIES))}

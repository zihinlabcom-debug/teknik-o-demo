import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {readOwnOpenMobileOffers}from '@/lib/mobile-offer-window';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'technician',readOwnOpenMobileOffers)}

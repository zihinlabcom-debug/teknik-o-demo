import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {technicianOffers}from '@/lib/operation-server';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'technician',async()=> (await technicianOffers(50)).slice(0,50))}

import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {customerRequestList}from '@/lib/operation-server';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'customer',async()=> (await customerRequestList(50)).slice(0,50).map(r=>({id:r.id,status:r.status,label:r.operation_status.label,operation:r.operation_status,category:r.category_name,paymentStatus:r.payment_status})))}

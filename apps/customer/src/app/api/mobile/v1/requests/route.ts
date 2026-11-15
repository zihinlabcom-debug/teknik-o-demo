import {mobileJson} from '../../../../../../../../src/lib/mobile-json';
import {createOwnMobileRequest} from '@/lib/mobile-request-create';
import {mobileRead,mobileCreateRequest}from '../../../../../../../../src/lib/mobile-gateway';
import {customerRequestList}from '@/lib/operation-server';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'customer',async()=> (await customerRequestList(50)).slice(0,50).map(r=>({id:r.id,status:r.status,label:r.operation_status.label,operation:r.operation_status,category:r.category_name,createdAt:r.created_at,paymentStatus:r.payment_status})))}

export async function POST(request:Request){return mobileCreateRequest(request,async()=>createOwnMobileRequest(await mobileJson(request,262144),request.signal))}

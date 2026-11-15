import {mobileRead,mobileSandboxPaymentWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {readOwnSandboxPayment,decideOwnSandboxPayment} from '@/lib/mobile-sandbox-payment';
export const dynamic='force-dynamic';
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileRead(req,'customer',()=>readOwnSandboxPayment(id))}
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileSandboxPaymentWrite(req,async()=>decideOwnSandboxPayment(id,await mobileJson(req,2048),req.signal))}

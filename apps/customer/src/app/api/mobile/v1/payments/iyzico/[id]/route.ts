import {mobileRead,mobileIyzicoSandboxWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {readOwnProviderSandbox,runOwnProviderSandbox} from '@/lib/mobile-provider-sandbox';
import {requestIp} from '@/lib/finance/iyzico/iyzico-stage12-http';
export const dynamic='force-dynamic';
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileRead(req,'customer',()=>readOwnProviderSandbox(id))}
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileIyzicoSandboxWrite(req,async()=>runOwnProviderSandbox(id,await mobileJson(req,2048),req.signal,requestIp(req)))}

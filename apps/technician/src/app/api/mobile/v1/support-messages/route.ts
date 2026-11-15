import {mobileRead,mobileCommunicationWrite} from '../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../src/lib/mobile-json';
import {readOwnGeneralSupport,readOwnSupportReceipt,submitOwnGeneralSupport} from '../../../../../../../../src/lib/mobile-support-preferences';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',()=>{const key=new URL(request.url).searchParams.get('key');return key===null?readOwnGeneralSupport():readOwnSupportReceipt(key)})}
export async function POST(request:Request){return mobileCommunicationWrite(request,'technician',async()=>submitOwnGeneralSupport(await mobileJson(request),request.signal))}

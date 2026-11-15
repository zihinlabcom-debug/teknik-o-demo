import {mobileRead,mobileServiceCommand} from '../../../../../../../../src/lib/mobile-gateway';
import {MobileError} from '../../../../../../../../src/lib/mobile-principal';
import {mobileJson} from '../../../../../../../../src/lib/mobile-json';
import {readOwnCorrections,writeOwnCorrection,correctionOperation} from '@/lib/mobile-corrections';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',()=>correctionOperation(async()=>{const params=new URL(request.url).searchParams,paged=params.get('history')==='1';if(params.has('history')&&!paged||params.has('cursor')&&!paged)throw new MobileError(400,'invalid_history_cursor');return readOwnCorrections(paged?params.get('cursor'):undefined)}))}
export async function POST(request:Request){return mobileServiceCommand(request,'technician',()=>correctionOperation(async()=>writeOwnCorrection(await mobileJson(request),request.signal)))}

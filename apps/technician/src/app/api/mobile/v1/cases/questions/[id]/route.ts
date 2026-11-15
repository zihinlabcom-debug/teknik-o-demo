import {mobileRead} from '../../../../../../../../../../src/lib/mobile-gateway';
import {readOwnCaseQuestion} from '../../../../../../../../../../src/lib/mobile-case-inbox';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return mobileRead(request,'technician',async()=>readOwnCaseQuestion((await context.params).id))}

import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {technicianDocumentLink} from '../../../../../../lib/admin-technician-document-link';
import {mobileOperation} from '../../../../../../lib/mobile-job';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){return mobileRead(request,'technician',()=>mobileOperation(async()=>({url:await technicianDocumentLink((await context.params).id)})))}

import {mobileStorageWrite} from '../../../../../../../../src/lib/mobile-gateway';
import {mobileUpload} from '../../../../../../../../src/lib/mobile-upload';
import {MobileError,mobileAccount} from '../../../../../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../../../../../src/lib/mobile-password';
import {uploadTechnicianDocument} from '@/lib/technician-documents';
import {ownTechnicianProfile} from '@/lib/technician-management';
import {mobileOperation} from '@/lib/mobile-job';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobileStorageWrite(request,'technician',()=>mobileOperation(async()=>{
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 const {file,form}=await mobileUpload(request,['file','categoryId','currentPassword']);
 const categoryId=form.get('categoryId'),password=form.get('currentPassword');
 if(typeof categoryId!=='string'||typeof password!=='string'||!password||password.length>128)throw new MobileError(400,'invalid_upload');
 if(!await verifyMobilePassword(actor.id,password))throw new MobileError(403,'invalid_password');
 if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
 const result=await uploadTechnicianDocument(file,categoryId),profile=await ownTechnicianProfile();
 if(!profile.documents.some(row=>row.id===result.id&&row.category_id===categoryId))throw new MobileError(503,'upload_unconfirmed');
 return result;
}))}

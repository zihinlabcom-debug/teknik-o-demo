import {verifyMobilePassword} from '../../../../../../../../../src/lib/mobile-password';
import {mobileStorageWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileUpload} from '../../../../../../../../../src/lib/mobile-upload';
import {MobileError} from '../../../../../../../../../src/lib/mobile-principal';
import {readOwnMobileProfile} from '../../../../../../../../../src/lib/mobile-profile-reader';
import {uploadTechnicianAvatar} from '@/lib/profile-server';
import {OperationError} from '@/lib/operation-error';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobileStorageWrite(request,'technician',async()=>{
 const {file,form}=await mobileUpload(request,['file','currentPassword']);
 try{await uploadTechnicianAvatar(file,form.get('currentPassword'),verifyMobilePassword,request.signal);const profile=await readOwnMobileProfile();if(!profile.avatarUrl)throw new MobileError(503,'upload_unconfirmed');return {profile};}
 catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}
})}

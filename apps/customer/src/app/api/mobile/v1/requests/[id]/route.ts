import {readServiceLocation} from '../../../../../../../../../src/lib/mobile-service-location';
import {adminSupabase} from '@/lib/account-supabase';
import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {MobileError,mobileAccount} from '../../../../../../../../../src/lib/mobile-principal';
import {customerRequestDetail} from '@/lib/operation-server';
import {OperationError} from '@/lib/operation-error';
import {ownAssignedTechnicianAvatar} from '@/lib/mobile-assigned-avatar';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
    return mobileRead(request,'customer',async()=>{
        if(mobileAccount()?.role!=='customer')throw new MobileError(403,'account_unavailable');
        try{
            const detail=await customerRequestDetail((await context.params).id);
            const location=await readServiceLocation(detail.address,{city:async id=>{const result=await adminSupabase().from('cities').select('name').eq('id',id).maybeSingle();if(result.error)throw new MobileError(503,'service_location_unavailable');return result.data},district:async(id,cityId)=>{const result=await adminSupabase().from('districts').select('name').eq('id',id).eq('city_id',cityId).maybeSingle();if(result.error)throw new MobileError(503,'service_location_unavailable');return result.data}});
            return {location,id:detail.id,category:detail.category_name,createdAt:detail.created_at,
                operation:{code:detail.operation_status.code,label:detail.operation_status.label},
                addressLine:detail.address?.address_line??null,technicianName:detail.technician?.name??null,
                technicianAvatarUrl:await ownAssignedTechnicianAvatar(detail.id,detail.job?.id??null),
                job:detail.job?{id:detail.job.id,status:detail.job.status}:null,
                appointments:detail.appointments.map(row=>({id:row.id,status:row.status,startsAt:row.starts_at,endsAt:row.ends_at}))};
        }catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error;}
    });
}

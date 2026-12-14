import { mobileRead, mobileAvailabilityWrite } from '../../../../../../../../src/lib/mobile-gateway';
import { availabilityCommand } from '../../../../../../../../src/lib/mobile-availability';
import { mobileAccount, MobileError } from '../../../../../../../../src/lib/mobile-principal';
import { adminSupabase } from '@/lib/account-supabase';
import { setOwnTechnicianAvailability } from '@/lib/technician-management';
import { OperationError } from '@/lib/operation-error';
export const dynamic = 'force-dynamic';
async function readAvailability() {
    const account = mobileAccount();
    if (!account || account.role !== 'technician') throw new MobileError(403, 'account_unavailable');
    const { data, error } = await adminSupabase().from('technician_profiles')
        .select('is_available,approval_status').eq('user_id', account.id).maybeSingle();
    if (error) throw new MobileError(503, 'availability_unavailable');
    if (!data || typeof data.is_available !== 'boolean') throw new MobileError(403, 'profile_unavailable');
    return { available: data.is_available, approved: data.approval_status === 'approved' };
}
export async function GET(request: Request) { return mobileRead(request, 'technician', readAvailability); }
export async function PUT(request: Request) {
    return mobileAvailabilityWrite(request, () => availabilityCommand(request, async available => {
        try { return await setOwnTechnicianAvailability(available); }
        catch (cause) {
            // T154 G1 / A14: an unverified payment account is a distinct, actionable refusal.
            if (cause instanceof OperationError && cause.code === 'payment_account_required') throw new MobileError(409, 'payment_account_required');
            throw new MobileError(409, 'availability_unavailable');
        }
    }, readAvailability));
}

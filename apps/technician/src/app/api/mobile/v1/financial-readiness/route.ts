import {mobileRead} from '../../../../../../../../src/lib/mobile-gateway';
import {readOwnFinancialReadiness} from '@/lib/mobile-financial-readiness';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',readOwnFinancialReadiness)}

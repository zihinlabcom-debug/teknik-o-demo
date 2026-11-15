import {mobileRead} from '../../../../../../../../src/lib/mobile-gateway';
import {readOwnCalendar} from '../../../../../lib/mobile-calendar';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',readOwnCalendar)}

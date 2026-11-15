import {mobileRead,mobileProfileWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
import {readOwnCategoryAssignments,addOwnCategoryAssignment} from '@/lib/mobile-category-assignments';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',readOwnCategoryAssignments)}
export async function PUT(request:Request){return mobileProfileWrite(request,'technician',async()=>addOwnCategoryAssignment(await mobileJson(request,2048),request.signal))}

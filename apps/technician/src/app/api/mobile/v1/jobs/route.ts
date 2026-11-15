import {mobileRead}from '../../../../../../../../src/lib/mobile-gateway';
import {technicianActiveJobs}from '@/lib/operation-server';
export const dynamic='force-dynamic';
export async function GET(req:Request){return mobileRead(req,'technician',async()=> (await technicianActiveJobs(50)).slice(0,50).map(row=>({id:row.id,status:row.status}))) }

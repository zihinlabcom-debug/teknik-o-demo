// T154 A6 — audited admin payout interventions (retry now, resolve a marketplace issue, release a blocked assignment
// for replanning). Same origin, 4 KiB body, admin role; the database re-validates and records every action.
import {adminPayoutAction} from '@/lib/t154-payout-admin';
import {parseStage10Json} from '@/lib/stage10-http';
import {operationErrorResponse} from '@/lib/operation-server';
import {assertT100Origin,t100PublicError} from '../../../../../../../../src/lib/t100-rpc';

export async function POST(request:Request){
  try{
    assertT100Origin(request,process.env.ADMIN_AUTH_ORIGIN);
    const body=await parseStage10Json(request,4096);
    return Response.json(await adminPayoutAction(body),{headers:{'Cache-Control':'no-store'}});
  }catch(error){
    const safe=t100PublicError(error);if(safe)return safe;
    const out=operationErrorResponse(error);
    return Response.json(out.body,{status:out.status,headers:{'Cache-Control':'no-store'}});
  }
}

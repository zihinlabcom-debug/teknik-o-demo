import {NextResponse} from 'next/server';
import {completeTechnicianJob,operationErrorResponse} from '@/lib/operation-server';
import {requestIp} from '@/lib/finance/iyzico-job-capture';

export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const {id}=await params;
    const raw=await req.text();
    let input:unknown;
    if(raw){
      try{input=JSON.parse(raw);}catch{return NextResponse.json({error:'Geçersiz bildirim.'},{status:400});}
    }
    const result=input===undefined
      ?await completeTechnicianJob(id,requestIp(req))
      :await completeTechnicianJob(id,requestIp(req),input);
    const pending=result.completion==='awaiting_customer';
    return NextResponse.json(result,{status:pending?202:200,headers:{'Cache-Control':'no-store'}});
  }
  catch(error){const result=operationErrorResponse(error); return NextResponse.json(result.body,{status:result.status,headers:{'Cache-Control':'no-store'}});}
}

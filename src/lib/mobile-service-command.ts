import { MobileError } from './mobile-principal';
export type TechnicianCommand='accept'|'appointment'|'start'|'complete';
export function technicianCommandInput(command:unknown,body:unknown):{command:TechnicianCommand;startsAt?:string} {
    if((command!=='accept'&&command!=='appointment'&&command!=='start'&&command!=='complete')||!body||typeof body!=='object'||Array.isArray(body))throw new MobileError(400,'invalid_command');
    const allowed=command==='appointment'?['startsAt']:command==='complete'?['finalAmount','reason']:[];
    if(Object.keys(body).some(key=>!allowed.includes(key)))throw new MobileError(400,'invalid_body');
    if(command==='appointment'){
        if(!('startsAt' in body)||typeof body.startsAt!=='string'||body.startsAt.length>64||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(body.startsAt)||!Number.isFinite(Date.parse(body.startsAt)))throw new MobileError(400,'invalid_appointment_time');
        return {command:'appointment',startsAt:body.startsAt};
    }
    return {command};
}

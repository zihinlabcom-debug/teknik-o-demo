export type Role = 'customer' | 'technician';
export type Account = {
    id: string;
    role: Role;
    active: true;
};
export function parseAccount(value: unknown, role: Role): Account { const a = value as Account; if (!a || typeof a.id !== 'string' || a.role !== role || a.active !== true)
    throw Error('account_unavailable'); return { id: a.id, role: a.role, active: true }; }
export type Summary = {
    id: string;
    status?: string; label?: string;
};
export const capabilities = Object.freeze({ readOnly: true, serviceMutations: false, finance: false, push: false });

export type OwnProfile = { id: string; name: string; phone: string; email?:string; avatarUrl: string | null; professional?:ProfessionalProfile };
export type OwnAddress = { id: string; slot:number;cityId:number;districtId:number; label: string; city: string; district: string; addressLine: string; isDefault: boolean };
export type CustomerProfileWrite = {name:string;addresses:{label:string;cityId:number;districtId:number;addressLine:string}[]};
export type Locations = {cities:{id:number;name:string}[];districts:{id:number;cityId:number;name:string}[]};
export function parseLocations(value:unknown):Locations {
    if(!value||typeof value!=='object'||!('cities' in value)||!Array.isArray(value.cities)||value.cities.length>10000||
        !('districts' in value)||!Array.isArray(value.districts)||value.districts.length>10000)throw Error('invalid_locations');
    const cities=value.cities.map(row=>{if(!row||!Number.isSafeInteger(row.id)||row.id<1||typeof row.name!=='string')throw Error('invalid_city');return {id:Number(row.id),name:String(row.name)}});
    const ids=new Set(cities.map(row=>row.id));
    const districts=value.districts.map(row=>{if(!row||!Number.isSafeInteger(row.id)||row.id<1||!ids.has(row.cityId)||typeof row.name!=='string')throw Error('invalid_district');return {id:Number(row.id),cityId:Number(row.cityId),name:String(row.name)}});
    if(new Set(districts.map(row=>row.id)).size!==districts.length||ids.size!==cities.length)throw Error('duplicate_location');
    return {cities,districts};
}
export function parseOwnProfile(value: unknown): OwnProfile {
    if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string' ||
        !('name' in value) || typeof value.name !== 'string' || value.name.length > 200 ||
        !('phone' in value) || typeof value.phone !== 'string' || value.phone.length > 40 || !('avatarUrl' in value)) throw Error('invalid_profile');
    if (value.avatarUrl !== null) {
        if (typeof value.avatarUrl !== 'string') throw Error('invalid_profile');
        const url = new URL(value.avatarUrl);
        if (url.origin !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || url.username || url.password ||
            !url.pathname.startsWith('/storage/v1/object/sign/profile-avatars/')) throw Error('invalid_avatar_url');
    }
    if('email' in value&&typeof value.email!=='string')throw Error('invalid_profile');
    return { id: value.id, name: value.name, phone: value.phone, ...('email' in value?{email:String(value.email)}:{}), avatarUrl: value.avatarUrl,...('professional' in value?{professional:parseProfessionalProfile(value.professional)}:{}) };
}
export function parseOwnAddresses(value: unknown): OwnAddress[] {
    if (!Array.isArray(value) || value.length > 3) throw Error('invalid_addresses');
    return value.map(row => {
        if (!row || typeof row.id !== 'string' || typeof row.label !== 'string' || row.label.length > 40 ||
            typeof row.city !== 'string' || typeof row.district !== 'string' || typeof row.addressLine !== 'string' ||
            row.addressLine.length > 500 || typeof row.isDefault !== 'boolean'||!Number.isSafeInteger(row.slot)||row.slot<1||row.slot>3||
            !Number.isSafeInteger(row.cityId)||row.cityId<1||!Number.isSafeInteger(row.districtId)||row.districtId<1) throw Error('invalid_address');
        return { id: row.id,slot:row.slot,cityId:row.cityId,districtId:row.districtId, label: row.label, city: row.city, district: row.district, addressLine: row.addressLine, isDefault: row.isDefault };
    });
}
export type ServiceLocation={city:string|null;district:string|null};
function parseServiceLocation(value:unknown):ServiceLocation|null{if(value===undefined||value===null)return null;if(typeof value!=='object'||!('city'in value)||!('district'in value)||![value.city,value.district].every(name=>name===null||typeof name==='string'&&name.length>0&&name.length<=200))throw Error('invalid_service_location');return {city:value.city as string|null,district:value.district as string|null}}
export type OwnJob = { location?:ServiceLocation|null;id: string; requestId?:string;status: string; category: string | null; addressLine: string | null;
    timeline?:{kind:'assigned'|'started'|'completed'|'cancelled';at:string}[];canSchedule?:boolean; completionReport?:{reportedAt:string;deadline:string}|null;
    appointments: {id:string;status:string;startsAt:string;endsAt:string|null}[] };
export function parseAppointments(value:unknown):OwnJob['appointments']{
    if(!Array.isArray(value)||value.length>100)throw Error('invalid_appointments');
    return value.map(row=>{
        if(!row||typeof row.id!=='string'||typeof row.status!=='string'||typeof row.startsAt!=='string'||!Number.isFinite(Date.parse(row.startsAt))||!(row.endsAt===null||typeof row.endsAt==='string'&&Number.isFinite(Date.parse(row.endsAt))))throw Error('invalid_appointment');
        return {id:row.id,status:row.status,startsAt:row.startsAt,endsAt:row.endsAt};
    });
}
export function parseOwnJob(value: unknown, id: string): OwnJob {
    if (!value || typeof value !== 'object' || !('id' in value) || value.id !== id ||
        !('status' in value) || typeof value.status !== 'string' || !['assigned','in_progress','completed','cancelled'].includes(value.status) ||
        !('category' in value) || !(value.category === null || typeof value.category === 'string') ||
        !('addressLine' in value) || !(value.addressLine === null || typeof value.addressLine === 'string') ||
        !('appointments' in value) || !Array.isArray(value.appointments) || value.appointments.length > 100) throw Error('invalid_job');
    if('requestId' in value&&(typeof value.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.requestId)))throw Error('invalid_job');
    const appointments = parseAppointments(value.appointments);
    if('canSchedule' in value&&typeof value.canSchedule!=='boolean')throw Error('invalid_job');
    let completionReport:OwnJob['completionReport']=null;
    if('completionReport' in value&&value.completionReport!==null){
        const report=value.completionReport;
        if(!report||typeof report!=='object'||!('reportedAt' in report)||typeof report.reportedAt!=='string'||!Number.isFinite(Date.parse(report.reportedAt))||!('deadline' in report)||typeof report.deadline!=='string'||!Number.isFinite(Date.parse(report.deadline)))throw Error('invalid_completion_report');
        completionReport={reportedAt:report.reportedAt,deadline:report.deadline};
    }
    let timeline:NonNullable<OwnJob['timeline']>=[];
    if('timeline' in value){if(!Array.isArray(value.timeline)||value.timeline.length>4)throw Error('invalid_job_timeline');const seen=new Set<string>();timeline=value.timeline.map(row=>{if(!row||typeof row.kind!=='string'||!['assigned','started','completed','cancelled'].includes(row.kind)||seen.has(row.kind)||typeof row.at!=='string'||!Number.isFinite(Date.parse(row.at)))throw Error('invalid_job_timeline');seen.add(row.kind);return {kind:row.kind as NonNullable<OwnJob['timeline']>[number]['kind'],at:row.at}}).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));}
    return {location:parseServiceLocation('location' in value?value.location:null),timeline,id,...('requestId' in value?{requestId:String(value.requestId)}:{}), status:value.status,category:value.category,addressLine:value.addressLine,appointments,canSchedule:'canSchedule' in value?value.canSchedule as boolean:false,completionReport};
}
export type OwnOffer={id:string;status:'pending'|'broadcasting'|'accepted'|'expired'|'cancelled';candidateStatus?:'offered'|'accepted'|'declined'|'withdrawn'|'expired'|null;canAccept:boolean;canDecline:boolean;expiresAt:string|null;serverNow:string|null;category:string|null;totalAmount:number|null;currency:'TRY'|null;diagnosisSummary?:{label:string;value:string}[]};
export type OwnRequest={location?:ServiceLocation|null;id:string;category:string;createdAt:string;operation:{code:string;label:string};addressLine:string|null;technicianName:string|null;technicianAvatarUrl:string|null;job:{id:string;status:string}|null;appointments:OwnJob['appointments']};
export function parseOwnRequest(value:unknown,id:string):OwnRequest{
    if(!value||typeof value!=='object'||!('id' in value)||value.id!==id||!('category' in value)||typeof value.category!=='string'||
        !('createdAt' in value)||typeof value.createdAt!=='string'||!Number.isFinite(Date.parse(value.createdAt))||
        !('operation' in value)||!value.operation||typeof value.operation!=='object'||!('code' in value.operation)||typeof value.operation.code!=='string'||!('label' in value.operation)||typeof value.operation.label!=='string'||
        !('addressLine' in value)||!(value.addressLine===null||typeof value.addressLine==='string')||!('technicianName' in value)||!(value.technicianName===null||typeof value.technicianName==='string')||!('job' in value))throw Error('invalid_request');
    let job:OwnRequest['job']=null;
    if(value.job!==null){if(!value.job||typeof value.job!=='object'||!('id' in value.job)||typeof value.job.id!=='string'||!('status' in value.job)||typeof value.job.status!=='string')throw Error('invalid_request_job');job={id:value.job.id,status:value.job.status};}
    const technicianAvatarUrl='technicianAvatarUrl'in value?value.technicianAvatarUrl:null;
    if(technicianAvatarUrl!==null){if(typeof technicianAvatarUrl!=='string'||!job)throw Error('invalid_assigned_avatar');const url=new URL(technicianAvatarUrl);if(url.origin!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||url.username||url.password||!/^\/storage\/v1\/object\/sign\/profile-avatars\/technician\/[a-f0-9-]{36}\/avatar$/i.test(url.pathname))throw Error('invalid_assigned_avatar');}
    const appointments=parseAppointments('appointments' in value?value.appointments:null);
    return {location:parseServiceLocation('location' in value?value.location:null),id,category:value.category,createdAt:value.createdAt,operation:{code:value.operation.code,label:value.operation.label},addressLine:value.addressLine,technicianName:value.technicianName,technicianAvatarUrl,job,appointments};
}
export function parseOwnOffer(value:unknown,id:string):OwnOffer{
    if(!value||typeof value!=='object'||!('id' in value)||value.id!==id||!('status' in value)||(typeof value.status!=='string'||!['pending','broadcasting','accepted','expired','cancelled'].includes(value.status))||
        !('category' in value)||!(value.category===null||typeof value.category==='string')||!('totalAmount' in value)||!(value.totalAmount===null||typeof value.totalAmount==='number'&&Number.isFinite(value.totalAmount)&&value.totalAmount>0)||
        !('currency' in value)||!(value.currency===null||value.currency==='TRY'))throw Error('invalid_offer');
    const serverNow='serverNow'in value?value.serverNow:null,expiresAt='expiresAt'in value?value.expiresAt:null,canAccept='canAccept'in value?value.canAccept:false;
    if(typeof canAccept!=='boolean'||!(serverNow===null||typeof serverNow==='string'&&Number.isFinite(Date.parse(serverNow)))||!(expiresAt===null||typeof expiresAt==='string'&&Number.isFinite(Date.parse(expiresAt)))||canAccept&&(serverNow===null||expiresAt!==null&&Date.parse(expiresAt)<=Date.parse(serverNow)))throw Error('invalid_offer_window');
    const canDecline='canDecline'in value?value.canDecline:false;if(typeof canDecline!=='boolean'||canDecline&&!canAccept)throw Error('invalid_offer_decline');
    const candidateStatus='candidateStatus'in value?value.candidateStatus:null;if(!(candidateStatus===null||typeof candidateStatus==='string'&&['offered','accepted','declined','withdrawn','expired'].includes(candidateStatus))||canAccept&&(!['pending','broadcasting'].includes(value.status)||candidateStatus!==null&&candidateStatus!=='offered'))throw Error('invalid_offer_state');
    if(!['pending','broadcasting'].includes(value.status)&&(candidateStatus===null||serverNow===null||!('canAccept'in value)||!('canDecline'in value)||canAccept||canDecline))throw Error('invalid_offer_state');
    const rawSummary='diagnosisSummary'in value?value.diagnosisSummary:[];
    if(!Array.isArray(rawSummary)||rawSummary.length>12||rawSummary.some(row=>!row||typeof row!=='object'||typeof row.label!=='string'||typeof row.value!=='string'||row.label.length>80||row.value.length>600))throw Error('invalid_offer_summary');
    const diagnosisSummary=rawSummary.map(row=>({label:String(row.label),value:String(row.value)}));
    return {id,status:value.status as OwnOffer['status'],candidateStatus:candidateStatus as OwnOffer['candidateStatus'],canAccept,canDecline,expiresAt,serverNow,category:value.category,totalAmount:value.totalAmount,currency:value.currency,diagnosisSummary};
}

export function parseSummaries(value:unknown):Summary[]{if(!Array.isArray(value)||value.length>50)throw Error('invalid_summaries');return value.map(row=>{if(!row||typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||row.status!==undefined&&typeof row.status!=='string'||row.label!==undefined&&typeof row.label!=='string')throw Error('invalid_summary');return {id:row.id,status:row.status,label:row.label}})}

export type ProfessionalProfile={approval:string;available:boolean;categories:{id:string;name:string;status:string;requiresDocument:boolean;hasSubmittedDocument:boolean;hasVerifiedDocument:boolean}[];documents:{id:string;categoryId:string;status:string;name:string}[];areas:string[]};
export function parseProfessionalProfile(value:unknown):ProfessionalProfile{
 const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
 if(!obj(value)||value.isActive!==true||!obj(value.profile)||typeof value.profile.approval_status!=='string'||typeof value.profile.is_available!=='boolean'||!Array.isArray(value.categories)||value.categories.length>250||!Array.isArray(value.documents)||value.documents.length>500||!Array.isArray(value.areas)||value.areas.length>1000)throw Error('invalid_professional_profile');
 const categories=value.categories.map(row=>{if(!obj(row)||typeof row.id!=='string'||typeof row.name!=='string'||typeof row.status!=='string'||typeof row.requiresDocument!=='boolean'||typeof row.hasSubmittedDocument!=='boolean'||typeof row.hasVerifiedDocument!=='boolean')throw Error('invalid_professional_category');return {id:row.id,name:row.name,status:row.status,requiresDocument:row.requiresDocument,hasSubmittedDocument:row.hasSubmittedDocument,hasVerifiedDocument:row.hasVerifiedDocument}});
 const documents=value.documents.map(row=>{if(!obj(row)||typeof row.id!=='string'||typeof row.category_id!=='string'||typeof row.status!=='string'||typeof row.original_file_name!=='string')throw Error('invalid_professional_document');return {id:row.id,categoryId:row.category_id,status:row.status,name:row.original_file_name}});
 const areas=value.areas.map(row=>{if(typeof row!=='string')throw Error('invalid_professional_area');return row});
 return {approval:value.profile.approval_status,available:value.profile.is_available,categories,documents,areas};
}

export type OwnCalendar={scope:'recent_active_jobs';truncated:boolean;appointments:(OwnJob['appointments'][number]&{jobId:string})[]};
export function parseOwnCalendar(value:unknown):OwnCalendar{
 if(!value||typeof value!=='object'||!('scope' in value)||value.scope!=='recent_active_jobs'||!('truncated' in value)||typeof value.truncated!=='boolean'||!('appointments' in value)||!Array.isArray(value.appointments))throw Error('invalid_calendar');
 const rawRows=value.appointments,rows=parseAppointments(rawRows);
 const ids=new Set<string>();const appointments=rows.map((row,index)=>{const raw=rawRows[index];if(!raw||typeof raw.jobId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw.jobId)||!['scheduled','confirmed'].includes(row.status)||ids.has(row.id))throw Error('invalid_calendar');ids.add(row.id);return {...row,jobId:raw.jobId}});
 return {scope:value.scope,truncated:value.truncated,appointments};
}

export type OwnCase={id:string;requestId:string;status:string;description:string;createdAt:string;kind:'complaint'|'warranty';customerReason?:string|null};
export type OwnCases={ownerId:string;truncated:boolean;complaints:OwnCase[];warranties:OwnCase[]};
export function parseOwnCases(value:unknown,owner:string):OwnCases{
 if(!value||typeof value!=='object'||!('ownerId' in value)||value.ownerId!==owner||!('truncated' in value)||typeof value.truncated!=='boolean'||!('complaints' in value)||!('warranties' in value))throw Error('invalid_cases');
 const parse=(rows:unknown,kind:OwnCase['kind'])=>{if(!Array.isArray(rows)||rows.length>50)throw Error('invalid_cases');const seen=new Set<string>();return rows.map(row=>{if(!row||typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||seen.has(row.id)||typeof row.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.requestId)||row.kind!==kind||typeof row.status!=='string'||typeof row.description!=='string'||row.description.length>1000||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw Error('invalid_case');if('customerReason'in row&&!(kind==='warranty'&&(row.customerReason===null||typeof row.customerReason==='string'&&row.customerReason.length<=1000)))throw Error('invalid_case_reason');seen.add(row.id);return {id:row.id,requestId:row.requestId,status:row.status,description:row.description,createdAt:row.createdAt,kind,...('customerReason'in row?{customerReason:row.customerReason}:{})}})};
 return {ownerId:owner,truncated:value.truncated,complaints:parse(value.complaints,'complaint'),warranties:parse(value.warranties,'warranty')};
}

export function ownDocumentUrl(value:unknown,owner:string):string{
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(owner)||!value||typeof value!=='object'||!('url' in value)||typeof value.url!=='string')throw Error('invalid_document_url');
 const url=new URL(value.url),prefix='/storage/v1/object/sign/technician-documents/technician/'+owner+'/';
 if(url.origin!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||url.username||url.password||url.hash||!url.pathname.startsWith(prefix)||!url.searchParams.get('token')||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(pdf|jpg|jpeg|png)$/i.test(url.pathname.slice(prefix.length)))throw Error('invalid_document_url');
 return url.href;
}

export type MobileServiceCategory='boiler'|'painting'|'cleaning'|'sofa_cleaning'|'carpet_cleaning';
export type AssessmentReply={category:MobileServiceCategory;expiresAt?:string;acceptedMaximum?:{currency:'TRY';totalMinor:number}|null;summary?:{label:string;value:string}[];conversationToken:string;message:string;options:string[];readyForPrice:boolean;assessmentComplete:boolean;price:{title:string;amount:string|null;lines:{label:string;value:string}[]}|null};
export function parseAssessment(value:unknown,category:MobileServiceCategory='boiler'):AssessmentReply{
 if(!value||typeof value!=='object'||!('category' in value)||value.category!==category||!('conversationToken' in value)||typeof value.conversationToken!=='string'||!value.conversationToken.startsWith('service.')||value.conversationToken.length>250000||!('message' in value)||typeof value.message!=='string'||value.message.length>12000||!('options' in value)||!Array.isArray(value.options)||value.options.length>100||value.options.some(x=>typeof x!=='string'||x.length>1000)||!('readyForPrice' in value)||typeof value.readyForPrice!=='boolean'||!('assessmentComplete' in value)||typeof value.assessmentComplete!=='boolean'||!('price' in value))throw Error('invalid_assessment');
 let price:AssessmentReply['price']=null;
 if(value.price!==null){const p=value.price;if(!p||typeof p!=='object'||!('title' in p)||typeof p.title!=='string'||!('amount' in p)||!(p.amount===null||typeof p.amount==='string')||!('lines' in p)||!Array.isArray(p.lines)||p.lines.length>20)throw Error('invalid_assessment_price');const lines=p.lines.map(row=>{if(!row||typeof row.label!=='string'||typeof row.value!=='string')throw Error('invalid_assessment_price');return {label:String(row.label),value:String(row.value)}});price={title:p.title,amount:p.amount,lines};}
 let acceptedMaximum:AssessmentReply['acceptedMaximum']=null;
 if('acceptedMaximum' in value&&value.acceptedMaximum!==null){const a=value.acceptedMaximum;if(!a||typeof a!=='object'||!('currency' in a)||a.currency!=='TRY'||!('totalMinor' in a)||!Number.isSafeInteger(a.totalMinor)||Number(a.totalMinor)<=0||Number(a.totalMinor)>999999999999)throw Error('invalid_accepted_price');acceptedMaximum={currency:'TRY',totalMinor:Number(a.totalMinor)}}
 let summary:NonNullable<AssessmentReply['summary']>=[];if('summary' in value){if(!Array.isArray(value.summary)||value.summary.length>100)throw Error('invalid_assessment_summary');summary=value.summary.map(row=>{if(!row||typeof row.label!=='string'||typeof row.value!=='string'||row.label.length>200||row.value.length>2000)throw Error('invalid_assessment_summary');return {label:String(row.label),value:String(row.value)}})}
 if('expiresAt' in value&&(typeof value.expiresAt!=='string'||!Number.isFinite(Date.parse(value.expiresAt))))throw Error('invalid_assessment_expiry');
 return {category,...('expiresAt' in value?{expiresAt:String(value.expiresAt)}:{}),acceptedMaximum,summary,conversationToken:value.conversationToken,message:value.message,options:value.options.map(String),readyForPrice:value.readyForPrice,assessmentComplete:value.assessmentComplete,price};
}

export type OwnNotifications={ownerId:string;readStateAvailable:boolean;scope:'case_notifications';truncated:boolean;items:{id:string;requestId:string;kind:'question'|'case_result'|'operation_decision';message:string;createdAt:string;read:boolean|null}[]};
export function parseNotifications(value:unknown,owner:string):OwnNotifications{
 if(!value||typeof value!=='object'||!('ownerId' in value)||value.ownerId!==owner||!('scope' in value)||value.scope!=='case_notifications'||!('truncated' in value)||typeof value.truncated!=='boolean'||!('items' in value)||!Array.isArray(value.items)||value.items.length>50)throw Error('invalid_notifications');
 const available='readStateAvailable'in value?value.readStateAvailable:false;if(typeof available!=='boolean')throw Error('invalid_notification_reads');
 const seen=new Set<string>();const items=value.items.map(row=>{if(!row||typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||seen.has(row.id)||typeof row.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.requestId)||!['question','case_result','operation_decision'].includes(row.kind)||typeof row.message!=='string'||row.message.length>2000||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw Error('invalid_notification');if(available?typeof row.read!=='boolean':row.read!==null&&row.read!==undefined)throw Error('invalid_notification_read');seen.add(row.id);return {read:available?row.read as boolean:null,id:row.id,requestId:row.requestId,kind:row.kind as OwnNotifications['items'][number]['kind'],message:row.message,createdAt:row.createdAt}});
 return {ownerId:owner,readStateAvailable:available,scope:value.scope,truncated:value.truncated,items};
}
export type OwnCasePage=OwnCases&{nextCursor:string|null};
export function parseOwnCasePage(raw:unknown,owner:string,kind:'complaint'|'warranty'):OwnCasePage{
 const value=parseOwnCases(raw,owner);if(!raw||typeof raw!=='object'||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor)))throw Error('invalid_case_page');const rows=kind==='complaint'?value.complaints:value.warranties,other=kind==='complaint'?value.warranties:value.complaints;
 if(rows.length>25||other.length||raw.nextCursor!==null&&rows.length!==25||value.truncated!==(raw.nextCursor!==null))throw Error('invalid_case_page');return {...value,nextCursor:raw.nextCursor};
}
export type OwnPayments={ownerId:string;truncated:boolean;items:{id:string;requestId:string;purpose:'initial'|'additional'|null;provider:'fake'|'iyzico';environment:'sandbox';status:string;currency:string;amountMinor:number;authorizedMinor:number;capturedMinor:number;refundedMinor:number;createdAt:string}[]};
export function parseOwnPayments(value:unknown,owner:string):OwnPayments{
 if(!value||typeof value!=='object'||!('ownerId' in value)||value.ownerId!==owner||!('truncated' in value)||typeof value.truncated!=='boolean'||!('items' in value)||!Array.isArray(value.items)||value.items.length>50)throw Error('invalid_payments');
 const seen=new Set<string>();const items=value.items.map(row=>{if(!row||typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||seen.has(row.id)||typeof row.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.requestId)||!['fake','iyzico'].includes(row.provider)||row.environment!=='sandbox'||typeof row.currency!=='string'||!/^[A-Z]{3}$/.test(row.currency)||typeof row.status!=='string'||!['pending_authorization','authorization_failed','authorized','capture_failed','captured','voided','partially_refunded','refunded','cancelled','requires_review'].includes(row.status)||!['amountMinor','authorizedMinor','capturedMinor','refundedMinor'].every(key=>Number.isSafeInteger(row[key])&&row[key]>=0)||row.amountMinor<=0||row.authorizedMinor>row.amountMinor||row.capturedMinor>row.authorizedMinor||row.refundedMinor>row.capturedMinor||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw Error('invalid_payment');const captured=row.capturedMinor,refunded=row.refundedMinor;
 const consistent=['pending_authorization','authorization_failed','cancelled','authorized','capture_failed','voided','requires_review'].includes(row.status)?captured===0&&refunded===0:row.status==='captured'?captured>0&&refunded===0:row.status==='partially_refunded'?captured>0&&refunded>0&&refunded<captured:row.status==='refunded'&&captured>0&&refunded===captured;
 if(!consistent||row.amountMinor>999999999999)throw Error('invalid_payment');
 if(row.purpose!==undefined&&row.purpose!==null&&!['initial','additional'].includes(row.purpose))throw Error('invalid_payment_purpose');
 seen.add(row.id);return {id:row.id,requestId:row.requestId,purpose:row.purpose===undefined||row.purpose===null?null:row.purpose as 'initial'|'additional',provider:row.provider as 'fake'|'iyzico',environment:'sandbox' as const,status:row.status,currency:row.currency,amountMinor:row.amountMinor,authorizedMinor:row.authorizedMinor,capturedMinor:row.capturedMinor,refundedMinor:row.refundedMinor,createdAt:row.createdAt}});
 return {ownerId:owner,truncated:value.truncated,items};
}

export type OwnPaymentPage=OwnPayments&{nextCursor:string|null};
export function parseOwnPaymentPage(raw:unknown,owner:string):OwnPaymentPage{
 const value=parseOwnPayments(raw,owner);if(!raw||typeof raw!=='object'||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor))||value.items.length>25||raw.nextCursor!==null&&value.items.length!==25||value.truncated!==(raw.nextCursor!==null))throw Error('invalid_payment_page');return {...value,nextCursor:raw.nextCursor};
}

export type RequestActions={requestId:string;jobId:string|null;jobStatus:string|null;serverNow:string;writeEnabled:boolean;currency:'TRY'|null;financeReady:boolean;execution:'simulation'|'sandbox'|'blocked';policy:{action:'closed'|'cancel'|'review';version:string;feeMinor:number;points:number;amountMinor:number;startsAt:string|null}|null;completion:{version:string;response:'pending'|'yes'|'no';deadline:string;voided:boolean;finalAmount?:number}|null;reviewOpen:boolean;held:boolean;finalization:{action:string;state:string}|null};
export function parseRequestActions(raw:unknown,id:string):RequestActions{
 const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
 if(!object(raw)||raw.requestId!==id||!(raw.jobId===null||typeof raw.jobId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw.jobId))||!(raw.jobStatus===null||typeof raw.jobStatus==='string')||typeof raw.serverNow!=='string'||!Number.isFinite(Date.parse(raw.serverNow))||typeof raw.writeEnabled!=='boolean'||!(raw.currency===null||raw.currency==='TRY')||typeof raw.financeReady!=='boolean'||(typeof raw.execution!=='string'||!['simulation','sandbox','blocked'].includes(raw.execution))||typeof raw.reviewOpen!=='boolean'||typeof raw.held!=='boolean')throw Error('invalid_request_actions');
 let policy:RequestActions['policy']=null,completion:RequestActions['completion']=null,finalization:RequestActions['finalization']=null;
 if(raw.policy!==null){const p=raw.policy;if(!object(p)||(typeof p.action!=='string'||!['closed','cancel','review'].includes(p.action))||typeof p.version!=='string'||!p.version||p.version.length>128||!['feeMinor','points','amountMinor'].every(key=>Number.isSafeInteger(p[key])&&Number(p[key])>=0)||Number(p.feeMinor)>Number(p.amountMinor)||!(p.startsAt===null||typeof p.startsAt==='string'&&Number.isFinite(Date.parse(p.startsAt))))throw Error('invalid_cancellation_policy');policy={action:p.action as 'closed'|'cancel'|'review',version:p.version,feeMinor:Number(p.feeMinor),points:Number(p.points),amountMinor:Number(p.amountMinor),startsAt:p.startsAt};}
 if(raw.completion!==null){const p=raw.completion;if(!object(p)||typeof p.version!=='string'||!p.version||p.version.length>128||(typeof p.response!=='string'||!['pending','yes','no'].includes(p.response))||typeof p.deadline!=='string'||!Number.isFinite(Date.parse(p.deadline))||typeof p.voided!=='boolean')throw Error('invalid_completion');completion={version:p.version,response:p.response as 'pending'|'yes'|'no',deadline:p.deadline,voided:p.voided,...(typeof p.finalAmount==="number"&&Number.isFinite(p.finalAmount)&&p.finalAmount>0?{finalAmount:p.finalAmount}:{})};}
 if(raw.finalization!==null){const p=raw.finalization;if(!object(p)||typeof p.action!=='string'||typeof p.state!=='string')throw Error('invalid_finalization');finalization={action:p.action,state:p.state};}
 if(raw.financeReady&&(raw.currency!=='TRY'||raw.execution==='blocked'))throw Error('invalid_finance_readiness');
 return {requestId:id,jobId:raw.jobId,jobStatus:raw.jobStatus,serverNow:raw.serverNow,writeEnabled:raw.writeEnabled,currency:raw.currency,financeReady:raw.financeReady,execution:raw.execution as RequestActions['execution'],policy,completion,reviewOpen:raw.reviewOpen,held:raw.held,finalization};
}

export type CreatedRequest={found:true;id:string;requestStatus:string;paymentIntentId:string;paymentStatus:string;provider:'fake'|'iyzico';environment:'sandbox';currency:'TRY';amountMinor:number};
export function parseCreatedRequest(value:unknown):CreatedRequest{
 if(!value||typeof value!=='object'||!('found' in value)||value.found!==true||!('id' in value)||typeof value.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.id)||!('paymentIntentId' in value)||typeof value.paymentIntentId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.paymentIntentId)||!('requestStatus' in value)||typeof value.requestStatus!=='string'||!('paymentStatus' in value)||typeof value.paymentStatus!=='string'||!('provider' in value)||(value.provider!=='fake'&&value.provider!=='iyzico')||!('environment' in value)||value.environment!=='sandbox'||!('currency' in value)||value.currency!=='TRY'||!('amountMinor' in value)||!Number.isSafeInteger(value.amountMinor)||Number(value.amountMinor)<=0||Number(value.amountMinor)>999999999999)throw Error('invalid_created_request');
 return {found:true,id:value.id,requestStatus:value.requestStatus,paymentIntentId:value.paymentIntentId,paymentStatus:value.paymentStatus,provider:value.provider,environment:'sandbox',currency:'TRY',amountMinor:Number(value.amountMinor)};
}

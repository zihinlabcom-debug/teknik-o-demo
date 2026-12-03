import {parseNotifications,type Role} from '@hizmetpey/contracts';
export function createNotificationTapHandler(owner:string,role:Role,read:(id:string)=>Promise<unknown>,open:(id:string)=>void,valid:()=>boolean,completed:Set<string>=new Set()){
 const pending=new Set<string>();let latest=0;
 return async(raw:unknown)=>{
  if(!valid()||!raw||typeof raw!=='object'||!('actionIdentifier'in raw)||raw.actionIdentifier!=='expo.modules.notifications.actions.DEFAULT'||!('notification'in raw)||!raw.notification||typeof raw.notification!=='object'||!('request'in raw.notification))return false;
  const request=raw.notification.request;if(!request||typeof request!=='object'||!('content'in request)||!request.content||typeof request.content!=='object'||!('data'in request.content))return false;
  const data=request.content.data;if(!data||typeof data!=='object'||!('notificationId'in data)||typeof data.notificationId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.notificationId)||!('role'in data)||data.role!==role)return false;
  const id=data.notificationId;if(completed.has(id)||pending.has(id))return false;pending.add(id);const version=++latest;
  try{const value=parseNotifications(await read(id),owner);if(!valid()||version!==latest||value.items.length!==1||value.items[0].id!==id||value.truncated)return false;open(id);completed.add(id);if(completed.size>100)completed.delete(completed.values().next().value!);return true}
  catch{return false}finally{pending.delete(id)}
 };
}

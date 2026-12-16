export function waitMode(activeMs:number){
 return activeMs>=40000?'review':activeMs>=20000?'leave':'wait';
}
export class ActiveTime{
 private pausedAt:number|null=null;
 private excluded=0;
 constructor(private readonly start:number){}
 pause(active:boolean,now:number){
  if(active&&this.pausedAt===null)this.pausedAt=now;
  if(!active&&this.pausedAt!==null){this.excluded+=now-this.pausedAt;this.pausedAt=null}
 }
 elapsed(now:number){return Math.max(0,(this.pausedAt??now)-this.start-this.excluded)}
}

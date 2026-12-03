export function appointmentISO(date:string,time:string):string {
    const day=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(date),clock=/^(\d{2}):(\d{2})$/.exec(time);
    if(!day||!clock)throw Error('invalid_appointment_time');
    const [d,m,y]=[Number(day[1]),Number(day[2]),Number(day[3])],h=Number(clock[1]),minute=Number(clock[2]);
    const calendar=new Date(Date.UTC(y,m-1,d));
    if(y<2020||calendar.getUTCFullYear()!==y||calendar.getUTCMonth()!==m-1||calendar.getUTCDate()!==d||h>23||minute>59)throw Error('invalid_appointment_time');
    // The product schedules in Turkey. The server rechecks its Istanbul-date
    // rules, assignment window and timezone; this is only input serialization.
    return `${day[3]}-${day[2]}-${day[1]}T${clock[1]}:${clock[2]}:00+03:00`;
}

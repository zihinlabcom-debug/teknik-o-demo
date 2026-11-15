import {MobileError} from './mobile-principal';
export function mobileMoneyMinor(value:unknown){
 if(typeof value!=='string'&&typeof value!=='number')throw new MobileError(503,'invalid_payment_amount');
 const match=String(value).match(/^([0-9]{1,10})(?:[.]([0-9]{1,2}))?$/);if(!match)throw new MobileError(503,'invalid_payment_amount');
 const amount=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
 if(!Number.isSafeInteger(amount)||amount<0)throw new MobileError(503,'invalid_payment_amount');return amount;
}

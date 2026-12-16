import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileFees,showFee,parseProviderBody,decimal8} from '../apps/customer/src/lib/finance/iyzico/g3-precision.ts';
test('F08 exact numeric tokens, missing vs zero and one fee per payment',()=>{
 const f=parseProviderBody('{"paidPrice":5000,"iyziCommissionRateAmount":46.15525,"iyziCommissionFee":0.25,"iyzicoCommission":123456789012.12345678}');
 assert.equal(f.paidPrice,5000);
 assert.equal(f.iyzicoCommission,'123456789012.12345678');
 const cost={rate:f.iyziCommissionRateAmount,fixed:f.iyziCommissionFee};
 assert.equal(reconcileFees(cost,[cost]),4640525000n);
 assert.equal(showFee(reconcileFees(cost,[cost])),'46,41 TL');
 assert.equal(decimal8(null),null);assert.equal(decimal8('0'),0n);
 assert.throws(()=>decimal8(46.15525));assert.throws(()=>decimal8('1.123456789'));
});
test('fee disagreement, zero and missing fixed cost',()=>{
 const cost={rate:'46.15525000',fixed:'0.25000000'};
 assert.throws(()=>reconcileFees(cost,[{...cost,fixed:'0'}]),/disagreement/);
 assert.equal(showFee(reconcileFees({...cost,fixed:null},[])),'Belirsiz');
 assert.equal(showFee(reconcileFees({rate:'0',fixed:'0'},[])),'0,00 TL');
});

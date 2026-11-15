import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileAccount,MobileError} from '../../../../../../../../../src/lib/mobile-principal';
import {DYO_PREVIEW_WARNING,DYO_SOURCE_SHA256,searchDyoWallColors} from '@/lib/painting-color-catalog-dyo';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'customer',async()=>{
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');const query=new URL(request.url).searchParams.get('q')??'';if(query.length>80||/[\x00-\x1f\x7f]/.test(query))throw new MobileError(400,'invalid_color_query');
 return {ownerId:actor.id,brand:'DYO',sourceVersion:DYO_SOURCE_SHA256,warning:DYO_PREVIEW_WARNING,colors:searchDyoWallColors(query).map(row=>({code:row.colorCode,name:row.colorName,previewHex:row.previewHex}))};
})}

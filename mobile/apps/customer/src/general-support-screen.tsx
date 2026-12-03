import React from 'react';
import {GeneralSupport,initialSupportTopic} from '../../../packages/ui/src/general-support';
import {useCustomer} from './context';
import {go} from './design';
import {RequestBrandPage} from './request-brand-ui';
export function ConnectedGeneralSupport({topic}:{topic?:unknown}={}){const data=useCustomer(),initialTopic=initialSupportTopic(topic);return <RequestBrandPage title="Bize Yazın" compact><GeneralSupport key={data.accountId+':'+initialTopic} initialTopic={initialTopic} onSaved={value=>go(value.topic==='suggestion'?'feedback-received':'message-received',{key:value.key})}/></RequestBrandPage>}

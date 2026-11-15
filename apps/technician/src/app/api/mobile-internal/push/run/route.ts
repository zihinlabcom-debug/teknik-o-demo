import {runCasePushWorker} from '../../../../../../../../src/lib/mobile-case-push-worker';
export const dynamic='force-dynamic';
export async function POST(request:Request){return runCasePushWorker(request,'technician')}

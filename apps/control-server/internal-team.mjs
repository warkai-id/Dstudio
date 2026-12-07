// Only verified provider wallet evidence may authorize future paid dispatch.
// No official wallet read contract has been confirmed; local lots are not evidence.
export const retiredVideoModels = new Set(['seedance-2.5 · 720P · 澜驰B(¥7.5)']);
export function hubmodelWalletStatus(){
 return {provider:'hubmodel',currency:'CNY',state:'unverified',balance:null,checkedAt:null,source:null,paidDispatchAllowed:false,reason:'HUBMODEL_WALLET_UNVERIFIED',message:'Saldo dompet Hubmodel belum terverifikasi. Penanggung jawab perlu memastikan akses pembacaan resmi; Generate tetap terkunci.'};
}
// A catalog match or a manual toggle is not wallet/receipt evidence.
export function hubmodelPaidControl({catalogReady=false,mediaHostsReady=false,separateMediaOrigin=false}={}){
 const blockers=[];
 if(!catalogReady)blockers.push('HUBMODEL_CATALOG_CHECK_REQUIRED');
 if(!mediaHostsReady)blockers.push('HUBMODEL_MEDIA_HOSTS_UNCONFIGURED');
 if(!separateMediaOrigin)blockers.push('SIGNED_MEDIA_ORIGIN_NOT_SEPARATED');
 blockers.push('HUBMODEL_WALLET_UNVERIFIED','HUBMODEL_PRICING_CONTRACT_PENDING','HUBMODEL_DEBIT_CONTRACT_UNVERIFIED','OWNER_CANARY_APPROVAL_PENDING');
 return {provider:'hubmodel',enabled:false,canEnable:false,blockers};
}
const paidPaths=new Set(['/api/video/submit','/api/motion/generate','/api/images/generate','/api/tts/generate','/api/workflow/dispatch','/api/workflow/analyse']);
export function teamMutationError(method,path){
 if(method==='GET'&&['/api/credits/me','/api/credits/prices','/api/video-control'].includes(path))return 'LEGACY_ADMIN_ACTION_RETIRED';
 if(!['POST','PUT','PATCH','DELETE'].includes(method))return null;
 if(path==='/api/video/preview'||path==='/api/motion/preview')return 'HUBMODEL_CONTRACT_UNVERIFIED';
 if(paidPaths.has(path))return 'HUBMODEL_WALLET_UNVERIFIED';
 if(path.startsWith('/api/credits/')||path.startsWith('/api/video-control')||path==='/api/key-pools/policy'||path==='/api/key-pools/preview'||path==='/api/keys')return 'LEGACY_ADMIN_ACTION_RETIRED';
 return null;
}

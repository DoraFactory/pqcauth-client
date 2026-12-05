// Compatibility facade for the original test page; implementations live in packages/.
export * from '@dorafactory/pqcauth-core/bytes';
export * from '@dorafactory/pqcauth-core/backup';
export * from '@dorafactory/pqcauth-sdk';
export * from '@dorafactory/pqcauth-core/password';

import {backupAlgorithm,openSeed} from '@dorafactory/pqcauth-core/backup';

export function openMlBackup(record,password,binding){
  if(backupAlgorithm(record)!==1 || ![2,4,7].includes(record.v))
    throw Error('This page supports encrypted ML-DSA-65 backups only. Import SLH backups in PQC Signer.');
  return openSeed(record,password,binding);
}

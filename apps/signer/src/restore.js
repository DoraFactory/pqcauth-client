import {generateKeyPair} from '@dorafactory/pqcauth-core/protocol';
import {readBackupSeed,backupAlgorithm} from '@dorafactory/pqcauth-core/backup';
import {b64,sha256} from '@dorafactory/pqcauth-core/bytes';
import {requiredAccountName} from './accounts.js';
import {binding,erase,roleAlgorithm,sameKeys} from './vault.js';

// Request-bound, worker-memory-only restoration. Never return a seed or password to the UI.
export class RestoreSession {
  constructor(now=Date.now){this.now=now;this.version=0;this.pending=null;}
  clear(){this.pending?.seed.fill(0);this.pending=null;this.version++;}
  async verify({id,owner,record,password,keys,expires,guard,previous=null}){
    this.clear();const version=this.version;let seed;
    try{
      if(record?.role!=='signing'||(keys&&(!keys.signingPublicKey||!keys.recoveryPublicKey)))throw Error('Import the signing backup for this account.');
      seed=await readBackupSeed(record,password,binding(owner,'signing'));
      const signingAlgorithm=backupAlgorithm(record),pair=generateKeyPair(signingAlgorithm,seed);
      try{if((keys&&(b64(pair.publicKey)!==keys.signingPublicKey||signingAlgorithm!==roleAlgorithm(keys,'signing')))||await sha256(pair.publicKey)!==record.public_key_sha256)throw Error('This backup does not match the registered key');}finally{erase(pair);}
      await guard();
      if(version!==this.version||this.now()>=expires)throw Error('Backup verification expired. Select the backup again.');
      this.pending={id,owner,previous,signingAlgorithm,expectedRecoveryHash:record.peer_sha256??null,keys:keys?{...keys}:null,seed,expires};seed=null;return true;
    }finally{seed?.fill(0);}
  }
  async save(id,owner,keyring,keys,guard,confirmReplacement=false,accountLabel){
    const p=this.pending;
    if(!p||p.id!==id||p.owner!==owner)throw Error('Verify the backup again before saving.');
    const name = p.previous ? undefined : requiredAccountName(accountLabel);
    try{
      const active=async()=>{
        await guard();
        if(this.pending!==p||this.now()>=p.expires)throw Error('Backup verification expired. Select the backup again.');
      };
      await active();
      if(!!keys!==!!p.keys||(keys&&!sameKeys(keys,p.keys)))throw Error('Registered keys changed. Verify the backup again.');
      if(p.previous&&!confirmReplacement)throw Error('Confirm replacing the local key first.');
      return await keyring.importRestoredSeed(owner,p.seed,keys,active,p.previous,p.expectedRecoveryHash,name,p.signingAlgorithm);
    }finally{if(this.pending===p)this.clear();}
  }
}

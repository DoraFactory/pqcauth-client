import { SIGNER_CHANNEL, SIGNER_IDLE_MS, SIGNER_SETUP_MAX_MS } from './signer-config.js';
import { SIGNER_EXTENSION_ID } from './signer-id.js';
import { walletRequest, intentRequest, exact } from './signer-protocol.js';
export class PqcSignerClient {
  constructor(runtime=globalThis.chrome?.runtime){this.runtime=runtime;}
  request(method,args={}) {
    if(method==='connect'||method==='getAccount')walletRequest(args);
    else if(method==='sign')intentRequest(args);
    else if(method==='ping')exact(args,[]);
    else throw Error('Unsupported signer method');
    if(method==='connect')return this.connectWithTicket(args);
    return this.send(method,args);
  }
  async connectWithTicket(wallet) {
    let ticket;
    try {
      ticket = await this.send('startConnect',wallet);
    } catch (error) {
      // Older signers reject this method before creating an approval.
      if (error.message === 'Unsupported signer method') return this.send('connect',wallet);
      throw error;
    }
    if (typeof ticket?.requestId !== 'string') throw Error('Invalid connection response');
    const deadline = Date.now() + SIGNER_SETUP_MAX_MS + 5000;
    while (Date.now() < deadline) {
      const result = await this.send('connectionStatus',{requestId:ticket.requestId});
      if (result?.account) return result.account;
      if (result?.pending !== true) throw Error('Invalid connection response');
      await new Promise(resolve => setTimeout(resolve,1500));
    }
    throw Error('Connection interrupted. Reconnect in Explorer.');
  }
  send(method,args) {
    return new Promise((resolve,reject)=>{
      if(!this.runtime?.sendMessage)return reject(Error('Install PQC Signer in Chrome, then reload this page.'));
      const needsApproval = method === 'connect' || method === 'sign';
      const deadline = method === 'connect' ? SIGNER_SETUP_MAX_MS : SIGNER_IDLE_MS;
      const timer = setTimeout(() => reject(Error(needsApproval
        ? 'Signer request expired. Close its window and try again.'
        : 'PQC Signer did not respond. Check the extension in Chrome, then try again.')),
        needsApproval ? deadline + 5000 : 8000);
      this.runtime.sendMessage(SIGNER_EXTENSION_ID,{channel:SIGNER_CHANNEL,method,args},response=>{
        clearTimeout(timer);
        const runtimeError=this.runtime.lastError;
        if(runtimeError){
          if (/port closed|channel closed|asynchronous response.*closed/i.test(runtimeError.message))
            return reject(Error('Signer request interrupted. Reopen the request in Explorer.'));
          return reject(Error('PQC Signer is unavailable. Check that it is installed and enabled.'));
        }
        if(response?.ok!==true)return reject(Error(response?.error||'Signer closed or unavailable.'));
        resolve(response.result);
      });
    });
  }
  connect(wallet){return this.request('connect',wallet);}
  getAccount(wallet){return this.request('getAccount',wallet);}
  sign(intent){return this.request('sign',intent);}
}

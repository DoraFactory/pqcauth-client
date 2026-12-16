// The worker exposes only the record version for saved recovery keys.
// Encrypted portable seeds still need their own password after migration.
export function needsRecoveryPassword(record) {
  return [2,4,7].includes(record?.v);
}

// A plaintext choice is valid for one download only.
export function resetExport(get, prefix) {
  get(prefix+'-password').value='';
  get(prefix+'-password').type='password';
  get(prefix+'-plain').open=false;
  get(prefix+'-confirm').checked=false;
}
export function exportOptions(get,prefix){
  const plaintext=get(prefix+'-plain').open===true;
  const confirmPlaintext=get(prefix+'-confirm').checked===true;
  const backupPassword=get(prefix+'-password').value;
  resetExport(get,prefix);
  if(plaintext&&!confirmPlaintext)throw Error('Confirm the unencrypted export or close that option.');
  return {backupPassword,plaintext,confirmPlaintext:plaintext&&confirmPlaintext};
}

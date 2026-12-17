// A document change must be reviewed and versioned before it can ship.
export const documents = {
  terms: { version: '2026-12-13.r3', hash: '0fa446b4bb51cfefffa67ddf2cd6e3faab6405827aa9c23682ae426ac81eb9bd' },
  privacy: { version: '2026-12-13.r3', hash: '740552b4b5f95a48a1ed030fbf4125f6a99a250d691bc49b471f2af9503fdfce' },
};
export const consentKey = 'legal:acceptance';
export const revision = documents.terms.hash + ':' + documents.privacy.hash;
export function isCurrent(record) {
  return record?.revision === revision && record.terms === documents.terms.version &&
    record.privacy === documents.privacy.version && Number.isSafeInteger(record.checkedAt) &&
    record.checkedAt > 0 && Number.isSafeInteger(record.acceptedAt) && record.acceptedAt >= record.checkedAt;
}
export async function readConsent(storage) {
  return (await storage.get(consentKey))[consentKey];
}
export async function acceptConsent(storage, args, now = Date.now()) {
  if (args.agreed !== true || args.revision !== revision || !Number.isSafeInteger(args.checkedAt) ||
      args.checkedAt <= 0 || args.checkedAt > now || now - args.checkedAt > 30 * 60 * 1000)
    throw Error('Review the current documents and check the box again.');
  const previous = await readConsent(storage);
  if (isCurrent(previous)) return previous;
  const record = { revision, terms: documents.terms.version, privacy: documents.privacy.version,
    checkedAt: args.checkedAt, acceptedAt: now };
  await storage.set({ [consentKey]: record, [consentKey + ':' + revision]: record });
  return record;
}

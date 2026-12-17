// A document change must be reviewed and versioned before it can ship.
export const documents = {
  terms: { version: '2026-12-13.r2', hash: '75f521d47bb3181eec940edfde4ea4b09f4adefc06f01d7706e8be29c7ea98c4' },
  privacy: { version: '2026-12-13.r2', hash: 'b7af28b639bd58faf9fc1ebd8e2f7a6fe4d3a97988631c41f802c610f320c32e' },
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

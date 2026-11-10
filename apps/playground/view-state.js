// Presentation only. Transaction guards and backup validation remain authoritative.
export function keyStage(s) {
  if (!s.connected) return 'connect';
  if (s.checked === false) return 'checking';
  if (s.awaitingActivation) return 'waiting';
  if (s.registered && s.matches === false) return 'mismatch';
  if (s.importing) return 'restore';
  if (s.registered) {
    if (s.matches === false) return 'mismatch';
    if (!s.stored) return 'restore';
    return s.signing ? 'ready' : 'unlock';
  }
  if (!s.stored && !s.signing) return 'create';
  if (!s.signing) return 'resume';
  if (!s.signingVerified) return 'backup-sign';
  if (!s.recoveryVerified) return 'backup-recovery';
  return 'register';
}

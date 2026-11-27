// Keep native Save As dialogs independent of toolbar popup focus.
const live = new Set();
function release(url) {
  if (live.delete(url)) URL.revokeObjectURL(url);
}
window.addEventListener('pagehide', () => live.forEach(release));
export function downloadBackup(file, filename) {
  const url = URL.createObjectURL(file);
  live.add(url);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    setTimeout(() => release(url), 60000);
  }
}

/** Saves a file made in the browser (an export, backup codes) through a temporary link. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  // Some browsers start the download after click() returns.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

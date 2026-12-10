/** Small helpers shared by the reader and the notes editor (no pdf.js here, so they stay light). */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function uid(prefix = ''): string {
  return prefix + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);
}

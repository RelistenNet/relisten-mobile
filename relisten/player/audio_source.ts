/** Recognize M4A by the media URL, including URLs with a query string. */
export function isM4AUrl(url: string) {
  return url.split(/[?#]/, 1)[0].toLowerCase().endsWith('.m4a');
}

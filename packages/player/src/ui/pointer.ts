/** A finger is the main pointer (a phone, a tablet): the texts speak of taps, not of a mouse and keys. */
export function isTouch(doc: Document): boolean {
  return doc.defaultView?.matchMedia('(pointer: coarse)').matches === true;
}

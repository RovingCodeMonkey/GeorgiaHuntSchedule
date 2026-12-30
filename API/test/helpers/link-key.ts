/**
 * A link's key with another signature, whatever `key` is. By its first character: put over the last two, a fixed text is the
 * right one in 1 of 1,024 keys, as the last character holds two bits that don't count.
 */
export const forged = (key: string): string => {
  const at = key.indexOf('.') + 1;
  return `${key.slice(0, at)}${key[at] === 'A' ? 'B' : 'A'}${key.slice(at + 1)}`;
};

/** A word as a POSIX shell reads it back, so a command shown in a message is safe to paste. */
export function shellQuote(word: string): string {
  return /^[A-Za-z0-9_./@%+,-][A-Za-z0-9_./:=@%+,#-]*$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;
}

// PostgreSQL char_length counts Unicode code points. JS string.length and
// textarea maxlength count UTF-16 units, which double-count many emoji.
export function bioLength(value) {
  return Array.from(String(value ?? '').trim()).length;
}
export function bioLengthProblem(value) {
  const length = bioLength(value);
  if (length < 20) return 'Write a bio of at least 20 characters. Current count is ' + length + '.';
  if (length > 600) return 'Shorten your bio to 600 characters. Current count is ' + length + '.';
  return '';
}

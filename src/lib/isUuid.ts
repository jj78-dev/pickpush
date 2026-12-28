const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** URL に含まれる ID を DB に渡す前に、形式を確かめる。 */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Names of character sets that sb-sl7 does not know, although they name a
 * character set it supports: the ISO registrations of ASCII, Latin-1 and
 * UTF-8.
 */
const ALIASES: Record<string, string> = {
  "ISO IR6": "ASCII",
  "ISO IR100": "8859/1",
  "ISO IR192": "UNICODE UTF-8",
};

/** Character sets of HL7 table 0211, apart from `8859/<n>`. */
const TABLE_0211 = new Set([
  "ASCII",
  "ISO IR6",
  "ISO IR14",
  "ISO IR87",
  "ISO IR100",
  "ISO IR159",
  "ISO IR192",
  "GB 18030-2000",
  "KS X 1001",
  "CNS 11643-1992",
  "BIG-5",
  "UNICODE",
  "UNICODE UTF-8",
  "UNICODE UTF-16",
  "UNICODE UTF-32",
]);

/** Stands in for an MSH-18 value that is not a character set of table 0211. */
export const INVALID_MSH18 = "<invalid MSH-18>";

function normalise(name: string): string {
  return `${name}`.trim().toUpperCase();
}

/**
 * The name sb-sl7 understands for the given character set: an alias is
 * replaced, any other name is passed on unchanged.
 */
export function resolveCharset(name: string): string {
  return ALIASES[normalise(name)] ?? name;
}

/**
 * The character set of MSH-18 as it may be logged above TRACE. MSH-18 comes
 * from the sender, so only a name of HL7 table 0211 is logged; any other
 * value could be message content and is replaced by {@link INVALID_MSH18}.
 */
export function describeMessageCharset(name: string): string {
  const normalised = normalise(name);
  return TABLE_0211.has(normalised) || /^8859\/\d{1,2}$/.test(normalised)
    ? normalised
    : INVALID_MSH18;
}

/**
 * The configured default character set as it may be logged: a configuration
 * value, but still shortened to something that looks like a name.
 */
export function describeConfiguredCharset(name: string): string {
  return /^[A-Za-z0-9 /_.-]{1,32}$/.test(name) ? name : "<invalid name>";
}

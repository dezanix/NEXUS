export interface BulkInviteParseResult {
  validEmails: string[];
  invalidTokens: string[];
  duplicateCount: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ANGLE_EMAIL_REGEX = /<([^<>\s]+@[^<>\s]+\.[^<>\s]+)>/g;

/**
 * Parses an arbitrary string containing one or many email addresses
 * (comma, semicolon, newline, whitespace, or "Name <email>" formatted).
 * Intentionally imposes NO upper bound on how many emails can be queued.
 */
export function parseBulkInviteEmails(
  rawInput: string,
  existingEmails: Iterable<string> = []
): BulkInviteParseResult {
  const seen = new Set<string>();
  for (const item of existingEmails) {
    const clean = item.trim().toLowerCase().slice(0, 254);
    if (clean) seen.add(clean);
  }

  const validEmails: string[] = [];
  const invalidTokens: string[] = [];
  let duplicateCount = 0;

  if (!rawInput || !rawInput.trim()) {
    return { validEmails, invalidTokens, duplicateCount };
  }

  // Split first by comma, semicolon, or line breaks so "Name <email>" stays intact
  const segments = rawInput.split(/[,;\r\n]+/);

  for (const segment of segments) {
    const trimmedSegment = segment.trim();
    if (!trimmedSegment) continue;

    // Extract any <email@domain> occurrences inside the segment first
    const angleMatches: string[] = [];
    let match: RegExpExecArray | null;
    ANGLE_EMAIL_REGEX.lastIndex = 0;
    while ((match = ANGLE_EMAIL_REGEX.exec(trimmedSegment)) !== null) {
      angleMatches.push(match[1]);
    }

    const candidates =
      angleMatches.length > 0
        ? angleMatches
        : trimmedSegment.split(/\s+/).filter(Boolean);

    for (const rawCandidate of candidates) {
      const cleaned = rawCandidate
        .replace(/^['"<>()[\]]+|['"<>()[\]]+$/g, '')
        .trim()
        .toLowerCase()
        .slice(0, 254);

      if (!cleaned) continue;

      if (!EMAIL_REGEX.test(cleaned)) {
        invalidTokens.push(rawCandidate.trim());
        continue;
      }

      if (seen.has(cleaned)) {
        duplicateCount += 1;
        continue;
      }

      seen.add(cleaned);
      validEmails.push(cleaned);
    }
  }

  return { validEmails, invalidTokens, duplicateCount };
}

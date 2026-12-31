const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const HUMAN_DATE_RE =
  /^(?:[A-Za-z]+day,\s*)?([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})(?:\s+(?:@\s*|at\s+)(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?$/i;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function calendarDate(year: number, monthIndex: number, day: number): string | null {
  const date = new Date(Date.UTC(year, monthIndex, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== monthIndex ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
}

export function isValidIsoDate(value: string): boolean {
  const match = value.match(ISO_DATE_RE);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  return calendarDate(year, month - 1, day) !== null;
}

/**
 * Converts the archive's human-readable dates to a YYYY-MM-DD calendar date.
 * Returns null for malformed or missing values instead of guessing.
 */
export function normalizeSearchDate(raw: string): string | null {
  const match = raw.trim().match(HUMAN_DATE_RE);
  if (!match) return null;

  const monthIndex = MONTHS[match[1].toLowerCase()];
  if (monthIndex === undefined) return null;

  const day = Number(match[2]);
  const year = Number(match[3]);
  if (day < 1 || day > 31 || year < 1 || year > 9999) return null;

  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const meridiem = match[6]?.toUpperCase();
    if (minute > 59) return null;
    if (meridiem) {
      if (hour < 1 || hour > 12) return null;
    } else if (hour > 23) {
      return null;
    }
  }

  return calendarDate(year, monthIndex, day);
}

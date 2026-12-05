import type { NyseSessionSplit } from "@/contracts/coingecko";

export const NYSE_COMPUTED_NOTE =
  "App-computed from CoinGecko hourly market chart — not a CoinGecko field" as const;

export const NYSE_OPEN_MINUTES_ET = 9 * 60 + 30; // 09:30 ET
export const NYSE_CLOSE_MINUTES_ET = 16 * 60; // 16:00 ET
export const NYSE_EARLY_CLOSE_MINUTES_ET = 13 * 60; // 13:00 ET

/**
 * Official NYSE full-day holidays (2025-2027) in YYYY-MM-DD (America/New_York).
 */
export const NYSE_FULL_HOLIDAYS: ReadonlySet<string> = new Set([
  // 2025
  "2025-01-01",
  "2025-01-09",
  "2025-01-20",
  "2025-02-17",
  "2025-04-18",
  "2025-05-26",
  "2025-06-19",
  "2025-07-04",
  "2025-09-01",
  "2025-11-27",
  "2025-12-25",
  // 2026
  "2026-01-01",
  "2026-01-19",
  "2026-02-16",
  "2026-04-03",
  "2026-05-25",
  "2026-06-19",
  "2026-07-03",
  "2026-09-07",
  "2026-11-26",
  "2026-12-25",
  // 2027
  "2027-01-01",
  "2027-01-18",
  "2027-02-15",
  "2027-03-26",
  "2027-05-31",
  "2027-06-18",
  "2027-07-05",
  "2027-09-06",
  "2027-11-25",
  "2027-12-24",
]);

/**
 * Official NYSE 13:00 ET early-close trading sessions (2025-2027).
 */
export const NYSE_EARLY_CLOSE_DATES: ReadonlySet<string> = new Set([
  // 2025
  "2025-07-03",
  "2025-11-28",
  "2025-12-24",
  // 2026
  "2026-11-27",
  "2026-12-24",
  // 2027
  "2027-11-26",
]);

const etFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export interface NyseEasternParts {
  etDate: string;
  weekday: string;
  hour: number;
  minute: number;
  minutesSinceMidnight: number;
}

export interface NyseSessionInfo extends NyseEasternParts {
  isWeekend: boolean;
  isHoliday: boolean;
  isEarlyClose: boolean;
  closeMinutes: number;
  isRegularSession: boolean;
  sessionKind:
    | "regular"
    | "off_hours_premarket"
    | "off_hours_afterhours"
    | "off_hours_weekend"
    | "off_hours_holiday";
}

export function getNyseEasternParts(timestampMs: number): NyseEasternParts {
  const parts = etFormatter.formatToParts(new Date(timestampMs));
  let year = "1970";
  let month = "01";
  let day = "01";
  let weekday = "Thu";
  let hour = 0;
  let minute = 0;

  for (const part of parts) {
    switch (part.type) {
      case "year":
        year = part.value;
        break;
      case "month":
        month = part.value;
        break;
      case "day":
        day = part.value;
        break;
      case "weekday":
        weekday = part.value;
        break;
      case "hour":
        hour = Number(part.value) % 24;
        break;
      case "minute":
        minute = Number(part.value);
        break;
      default:
        break;
    }
  }

  return {
    etDate: `${year}-${month}-${day}`,
    weekday,
    hour,
    minute,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

export function getNyseSessionInfo(timestampMs: number): NyseSessionInfo {
  const parts = getNyseEasternParts(timestampMs);
  const isWeekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  const isHoliday = NYSE_FULL_HOLIDAYS.has(parts.etDate);
  const isEarlyClose = !isWeekend && !isHoliday && NYSE_EARLY_CLOSE_DATES.has(parts.etDate);
  const closeMinutes = isEarlyClose ? NYSE_EARLY_CLOSE_MINUTES_ET : NYSE_CLOSE_MINUTES_ET;

  if (isWeekend) {
    return {
      ...parts,
      isWeekend,
      isHoliday,
      isEarlyClose,
      closeMinutes: 0,
      isRegularSession: false,
      sessionKind: "off_hours_weekend",
    };
  }

  if (isHoliday) {
    return {
      ...parts,
      isWeekend,
      isHoliday,
      isEarlyClose,
      closeMinutes: 0,
      isRegularSession: false,
      sessionKind: "off_hours_holiday",
    };
  }

  const isRegularSession =
    parts.minutesSinceMidnight >= NYSE_OPEN_MINUTES_ET &&
    parts.minutesSinceMidnight < closeMinutes;

  const sessionKind = isRegularSession
    ? "regular"
    : parts.minutesSinceMidnight < NYSE_OPEN_MINUTES_ET
      ? "off_hours_premarket"
      : "off_hours_afterhours";

  return {
    ...parts,
    isWeekend,
    isHoliday,
    isEarlyClose,
    closeMinutes,
    isRegularSession,
    sessionKind,
  };
}

export function isNyseRegularSession(timestampMs: number): boolean {
  return getNyseSessionInfo(timestampMs).isRegularSession;
}

function roundPct(factor: number): number {
  return Math.round((factor - 1) * 100 * 10_000) / 10_000;
}

/**
 * Splits a chronological series of [timestampMs, price] points (hourly CoinGecko
 * market chart) into compounded regular-NYSE-hours vs off-hours returns.
 *
 * Mathematically preserves:
 * (1 + regularSessionReturnPct / 100) * (1 + offHoursReturnPct / 100) - 1 === totalReturnPct / 100
 */
export function splitNyseSessions(
  series: ReadonlyArray<readonly [number, number]>,
  windowDays?: number,
): NyseSessionSplit {
  const valid = series
    .filter(
      (pt): pt is readonly [number, number] =>
        Array.isArray(pt) &&
        pt.length >= 2 &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1]) &&
        pt[1] > 0,
    )
    .slice()
    .sort((a, b) => a[0] - b[0]);

  if (valid.length < 2) {
    return {
      regularSessionReturnPct: 0,
      offHoursReturnPct: 0,
      totalReturnPct: 0,
      regularHoursCount: 0,
      offHoursCount: 0,
      windowDays: windowDays && windowDays > 0 ? Math.round(windowDays) : 0,
      computedNote: NYSE_COMPUTED_NOTE,
    };
  }

  const latestTs = valid[valid.length - 1][0];
  const filtered =
    windowDays && windowDays > 0
      ? valid.filter(([ts]) => ts >= latestTs - windowDays * 86_400_000)
      : valid;

  const working = filtered.length >= 2 ? filtered : valid;
  const spanDays = Math.max(
    1,
    Math.round((working[working.length - 1][0] - working[0][0]) / 86_400_000),
  );
  const resolvedWindowDays = windowDays && windowDays > 0 ? Math.round(windowDays) : spanDays;

  let regularFactor = 1;
  let offHoursFactor = 1;
  let regularHoursCount = 0;
  let offHoursCount = 0;

  for (let i = 1; i < working.length; i++) {
    const [prevTs, prevPrice] = working[i - 1];
    const [currTs, currPrice] = working[i];
    if (currTs <= prevTs) continue;

    const ratio = currPrice / prevPrice;
    const midpointTs = Math.floor((prevTs + currTs) / 2);

    if (isNyseRegularSession(midpointTs)) {
      regularFactor *= ratio;
      regularHoursCount += 1;
    } else {
      offHoursFactor *= ratio;
      offHoursCount += 1;
    }
  }

  const totalFactor = regularFactor * offHoursFactor;

  return {
    regularSessionReturnPct: roundPct(regularFactor),
    offHoursReturnPct: roundPct(offHoursFactor),
    totalReturnPct: roundPct(totalFactor),
    regularHoursCount,
    offHoursCount,
    windowDays: resolvedWindowDays,
    computedNote: NYSE_COMPUTED_NOTE,
  };
}

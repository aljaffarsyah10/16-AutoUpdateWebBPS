import { z } from "zod";

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;

export interface MonthRange {
  month: string;
  start: Date;
  end: Date;
}

export function parseMonthRange(month: string): MonthRange {
  const trimmed = month.trim();
  if (!MONTH_REGEX.test(trimmed)) {
    throw new Error(`Format bulan tidak valid: "${month}". Gunakan YYYY-MM.`);
  }

  const [yearStr, monthStr] = trimmed.split("-");
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;

  // WITA (Asia/Makassar, UTC+8) month boundaries converted to UTC timestamps
  const start = new Date(
    Date.UTC(year, monthIndex, 1, 0, 0, 0, 0) - WITA_OFFSET_MS
  );
  const end = new Date(
    Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999) - WITA_OFFSET_MS
  );

  return {
    month: trimmed,
    start,
    end,
  };
}

export function isDateInMonth(date: Date, month: string): boolean {
  const { start, end } = parseMonthRange(month);
  const ts = date.getTime();
  return ts >= start.getTime() && ts <= end.getTime();
}

export function isDateBeforeMonth(date: Date, month: string): boolean {
  const { start } = parseMonthRange(month);
  return date.getTime() < start.getTime();
}

export function formatUtcDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

export function formatWitaDateKey(date: Date): string {
  const witaDate = new Date(date.getTime() + WITA_OFFSET_MS);
  const year = witaDate.getUTCFullYear();
  const month = String(witaDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(witaDate.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

export function getCurrentWitaMonth(date: Date = new Date()): string {
  const witaDate = new Date(date.getTime() + WITA_OFFSET_MS);
  const year = witaDate.getUTCFullYear();
  const month = String(witaDate.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatWitaIsoDate(date: Date): string {
  const witaDate = new Date(date.getTime() + WITA_OFFSET_MS);
  const year = witaDate.getUTCFullYear();
  const month = String(witaDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(witaDate.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isDateAfterWitaCutoff(
  date: Date,
  cutoffDate: string | null | undefined
): boolean {
  if (!cutoffDate) return true;
  const normalized = cutoffDate.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return true;
  return formatWitaIsoDate(date) > normalized;
}

const INDO_MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

export interface MonthlyPostGroup<T> {
  monthKey: string;
  label: string;
  posts: T[];
}

export function groupPostsByWitaMonth<
  T extends { publishedAt: string | Date },
>(posts: T[]): MonthlyPostGroup<T>[] {
  const groups = new Map<string, T[]>();

  for (const post of posts) {
    const dt =
      post.publishedAt instanceof Date
        ? post.publishedAt
        : new Date(post.publishedAt);
    const monthKey = Number.isNaN(dt.getTime())
      ? "0000-00"
      : getCurrentWitaMonth(dt);
    const list = groups.get(monthKey);
    if (list) {
      list.push(post);
    } else {
      groups.set(monthKey, [post]);
    }
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([monthKey, items]) => {
      const [yearStr, monthStr] = monthKey.split("-");
      const monthIdx = Number(monthStr) - 1;
      const monthName = INDO_MONTH_NAMES[monthIdx];
      const label =
        monthName && yearStr ? `${monthName} ${yearStr}` : "Tanggal Tidak Diketahui";
      return {
        monthKey,
        label,
        posts: items,
      };
    });
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function parseWitaDateRange(
  since: string,
  until: string
): { start: Date; end: Date } {
  if (!ISO_DATE_REGEX.test(since) || !ISO_DATE_REGEX.test(until)) {
    throw new Error("Format tanggal since/until harus YYYY-MM-DD.");
  }
  if (since > until) {
    throw new Error("Tanggal 'since' tidak boleh lebih besar dari 'until'.");
  }
  const [sy, sm, sd] = since.split("-").map(Number);
  const [ey, em, ed] = until.split("-").map(Number);
  return {
    start: new Date(Date.UTC(sy, sm - 1, sd, 0, 0, 0, 0) - WITA_OFFSET_MS),
    end: new Date(Date.UTC(ey, em - 1, ed, 23, 59, 59, 999) - WITA_OFFSET_MS),
  };
}

export function isDateInWitaRange(
  date: Date,
  since: string,
  until: string
): boolean {
  const { start, end } = parseWitaDateRange(since, until);
  const ts = date.getTime();
  return ts >= start.getTime() && ts <= end.getTime();
}

export const IgSyncRequestSchema = z
  .object({
    mode: z.enum(["recent", "month", "range"]).optional(),
    month: z
      .string()
      .regex(MONTH_REGEX, "Format bulan harus YYYY-MM.")
      .optional(),
    since: z
      .string()
      .regex(ISO_DATE_REGEX, "Format since harus YYYY-MM-DD.")
      .optional(),
    until: z
      .string()
      .regex(ISO_DATE_REGEX, "Format until harus YYYY-MM-DD.")
      .optional(),
    force: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "month" && !val.month) {
      ctx.addIssue({
        code: "custom",
        path: ["month"],
        message: "Field month wajib diisi saat mode adalah 'month'.",
      });
    }
    if (val.mode === "range") {
      if (!val.since || !val.until) {
        ctx.addIssue({
          code: "custom",
          path: ["since"],
          message: "Field since dan until wajib diisi saat mode adalah 'range'.",
        });
      } else if (val.since > val.until) {
        ctx.addIssue({
          code: "custom",
          path: ["until"],
          message: "Tanggal until harus lebih besar atau sama dengan since.",
        });
      }
    }
  });

export type IgSyncRequest = z.infer<typeof IgSyncRequestSchema>;

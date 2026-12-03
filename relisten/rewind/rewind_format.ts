import { parseRecordingDate } from '@/relisten/rewind/compute_rewind';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "May 8, 1977", "Mar 1970" or "1970", from a `displayDate` that may carry `XX`. */
export function formatShowDate(displayDate: string): string {
  const { year, month, day } = parseRecordingDate(displayDate);
  if (!year) {
    return displayDate;
  }
  if (!month) {
    return String(year);
  }
  return day ? `${MONTHS[month - 1]} ${day}, ${year}` : `${MONTHS[month - 1]} ${year}`;
}

/** "5/8/77", for tight spaces. */
export function formatShortShowDate(displayDate: string): string {
  const { year, month, day } = parseRecordingDate(displayDate);
  if (!year) {
    return displayDate;
  }
  const yy = String(year % 100).padStart(2, '0');
  return `${month ?? '?'}/${day ?? '?'}/${yy}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

/** "about 312 hours", or minutes below two hours. */
export function formatAboutHours(seconds: number): string {
  const hours = seconds / 3600;
  if (hours >= 2) {
    return `about ${formatCount(Math.round(hours))} hours`;
  }
  return `about ${Math.max(1, Math.round(seconds / 60))} minutes`;
}

/** "48:12" or "1:02:03". */
export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatHour(hour: number): string {
  const suffix = hour < 12 ? 'AM' : 'PM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display} ${suffix}`;
}

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function plural(count: number, one: string, many = `${one}s`) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

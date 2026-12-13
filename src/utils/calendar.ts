import { TenerifeEvent } from '../types';

function formatIcsDate(isoDate: string, timeText?: string): { start: string; end: string; allDay: boolean } {
  const clean = isoDate.slice(0, 10).replace(/-/g, '');
  if (timeText && /^\d{2}:\d{2}$/.test(timeText)) {
    const [hh, mm] = timeText.split(':').map(Number);
    const endH = String((hh + 2) % 24).padStart(2, '0');
    const startH = String(hh).padStart(2, '0');
    const min = String(mm).padStart(2, '0');
    return {
      start: `${clean}T${startH}${min}00`,
      end: `${clean}T${endH}${min}00`,
      allDay: false,
    };
  }
  // All-day event (end date is next day in ICS / Google Calendar)
  const d = new Date(isoDate.slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  const nextDay = d.toISOString().slice(0, 10).replace(/-/g, '');
  return { start: clean, end: nextDay, allDay: true };
}

export function getGoogleCalendarUrl(ev: TenerifeEvent): string {
  const { start, end } = formatIcsDate(ev.startDate, ev.timeText);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${start}/${end}`,
    details: `${ev.summary}\n\nEntradas e info: ${ev.ticketUrl}\nVía Planes Tenerife`,
    location: `${ev.venue}${ev.city && !ev.venue.includes(ev.city) ? `, ${ev.city}` : ''}`,
    ctz: 'Atlantic/Canary',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function downloadEventIcs(ev: TenerifeEvent): void {
  const { start, end, allDay } = formatIcsDate(ev.startDate, ev.timeText);
  const escapeIcs = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const dtStart = allDay ? `DTSTART;VALUE=DATE:${start}` : `DTSTART;TZID=Atlantic/Canary:${start}`;
  const dtEnd = allDay ? `DTEND;VALUE=DATE:${end}` : `DTEND;TZID=Atlantic/Canary:${end}`;
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Planes Tenerife//Agenda y Eventos//ES',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${ev.id}@planestenerife.es`,
    `DTSTAMP:${nowStamp}`,
    dtStart,
    dtEnd,
    `SUMMARY:${escapeIcs(ev.title)}`,
    `DESCRIPTION:${escapeIcs(`${ev.summary}\nEntradas: ${ev.ticketUrl}`)}`,
    `LOCATION:${escapeIcs(`${ev.venue}, ${ev.city}`)}`,
    `URL:${ev.ticketUrl}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ev.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 45)}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

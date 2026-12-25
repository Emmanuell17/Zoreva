import { getActiveCompany, getCurrentEmployeeId, subscribeCompany } from "@/lib/company/store";
import {
  getScheduleSnapshot,
  subscribeSchedule,
  type ScheduleSnapshot,
} from "@/lib/services/schedule";
import { daysFromNow, formatDayLabel, formatTimeRange } from "@/lib/utils";
import { shiftsForEmployee } from "@/lib/rota/week";
import { hoursForSignup, isPastShift } from "@/lib/shift-utils";
import type { AppNotification } from "@/types";

const readIds = new Set<string>();
const extraListeners = new Set<() => void>();

let notificationsSnapshot: AppNotification[] = [];

function rebuild(state: ScheduleSnapshot = getScheduleSnapshot()) {
  notificationsSnapshot = buildReminders(getCurrentEmployeeId(), state);
}

function emit() {
  extraListeners.forEach((listener) => listener());
}

subscribeSchedule(() => {
  rebuild();
  emit();
});

subscribeCompany(() => {
  rebuild();
  emit();
});

rebuild();

export function subscribeNotifications(listener: () => void) { 
  extraListeners.add(listener);
  return () => {
    extraListeners.delete(listener);
  };
}

export function buildReminders(
  employeeId: string = getCurrentEmployeeId(),
  state: ScheduleSnapshot = getScheduleSnapshot(),
): AppNotification[] {
  const timeZone = getActiveCompany()?.timezone;
  const now = new Date();
  const reminders: AppNotification[] = [];

  for (const { shift, signup } of shiftsForEmployee(employeeId, state.shifts, state.signups)) {
    const key = signup?.id ?? shift.id;
    const when = `${formatDayLabel(shift.date)} · ${formatTimeRange(shift.startTime, shift.endTime)}`;

    if (isPastShift(shift, now, timeZone)) {
      if (hoursForSignup(state.hours, shift.id, employeeId)) continue;
      reminders.push({
        id: `hours:${key}`,
        title: "Enter your hours",
        body: `Your ${when} shift is done. Enter the hours you worked.`,
        href: "/employee/hours",
        read: readIds.has(`hours:${key}`),
        createdAt: shift.date,
        type: "HOURS",
      });
      continue;
    }

    if (signup && signup.status !== "CONFIRMED") {
      reminders.push({
        id: `confirm:${key}`,
        title: "Confirm your shift",
        body: `Please confirm you are coming: ${when}.`,
        href: "/employee/schedule",
        read: readIds.has(`confirm:${key}`),
        createdAt: signup.selectedAt,
        type: "CONFIRM",
      });
      continue;
    }

    if (isTodayOrTomorrow(shift.date)) {
      reminders.push({
        id: `shift:${key}`,
        title: "Upcoming shift",
        body: signup ? `You are confirmed for ${when}.` : `Your manager put you on ${when}.`,
        href: "/employee/schedule",
        read: readIds.has(`shift:${key}`),
        createdAt: signup?.confirmedAt ?? signup?.selectedAt ?? shift.createdAt ?? shift.date,
        type: "SHIFT",
      });
    }
  }

  const rank = { CONFIRM: 0, HOURS: 1, SHIFT: 2 } as const;
  return reminders.sort(
    (a, b) =>
      rank[a.type] - rank[b.type] ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function isTodayOrTomorrow(date: string | Date): boolean {
  const days = daysFromNow(date);
  return days === 0 || days === 1;
}

export function getNotifications(): AppNotification[] {
  return notificationsSnapshot;
}

export function markNotificationRead(id: string) {
  readIds.add(id);
  rebuild();
  emit();
}

export function markAllNotificationsRead() {
  for (const reminder of notificationsSnapshot) {
    readIds.add(reminder.id);
  }
  rebuild();
  emit();
}

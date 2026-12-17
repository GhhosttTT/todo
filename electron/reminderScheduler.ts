import { Notification, nativeImage } from 'electron';
import type { Task } from '../src/types';
import type { TaskStore } from './taskStore';

const MAX_TIMEOUT_MS = 2_147_483_647;

function shouldScheduleReminder(task: Task): task is Task & { remindAt: string } {
  return Boolean(task.remindAt && !task.completedAt && !task.notifiedAt && Number.isFinite(Date.parse(task.remindAt)));
}

export class ReminderScheduler {
  private timers = new Map<string, NodeJS.Timeout>();
  private delivered = new Map<string, string>();
  private activeNotifications = new Set<Notification>();

  constructor(
    private readonly store: TaskStore,
    private readonly onChanged: () => void,
    private readonly onOpenTask: () => void,
    private readonly icon: Electron.NativeImage = nativeImage.createEmpty(),
  ) {}

  scheduleAll(): void {
    this.clear();
    const now = Date.now();
    const tasks = this.store.getSnapshot().tasks;
    const active = new Map(tasks.filter(shouldScheduleReminder).map((task) => [task.id, task.remindAt]));
    for (const [id, remindAt] of this.delivered) {
      if (active.get(id) !== remindAt) this.delivered.delete(id);
    }
    for (const task of tasks) {
      if (!shouldScheduleReminder(task) || this.delivered.get(task.id) === task.remindAt) continue;
      const dueAt = Date.parse(task.remindAt);
      const delay = Math.max(0, dueAt - now);
      const timer = setTimeout(() => {
        void this.fire(task.id, task.remindAt);
      }, Math.min(delay, MAX_TIMEOUT_MS));
      this.timers.set(task.id, timer);
    }
  }

  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private async fire(id: string, remindAt: string): Promise<void> {
    this.timers.delete(id);
    const snapshot = this.store.getSnapshot();
    const task = snapshot.tasks.find((item) => item.id === id);
    if (!task || !shouldScheduleReminder(task) || task.remindAt !== remindAt || this.delivered.get(id) === remindAt) return;

    const dueAt = Date.parse(task.remindAt);
    if (dueAt > Date.now()) {
      this.scheduleAll();
      return;
    }

    if (!Notification.isSupported()) return;

    const timeoutType = snapshot.settings?.notificationTimeoutType ?? 'default';
    const notification = new Notification({
      title: 'Todo 提醒',
      body: task.notes ? `${task.title}\n${task.notes.slice(0, 120)}` : task.title,
      icon: this.icon,
      silent: false,
      timeoutType: timeoutType === 'default' ? 'default' : 'never',
    });
    notification.on('click', this.onOpenTask);
    notification.on('close', () => this.activeNotifications.delete(notification));
    notification.show();
    this.delivered.set(id, remindAt);
    this.activeNotifications.add(notification);
    if (timeoutType === 'custom') {
      const seconds = Math.min(300, Math.max(3, snapshot.settings?.notificationDurationSeconds ?? 12));
      setTimeout(() => {
        notification.close();
        this.activeNotifications.delete(notification);
      }, seconds * 1000);
    }

    try {
      await this.store.markReminderNotified(id, remindAt);
      this.onChanged();
    } catch (error) {
      // The OS notification was already sent. Keep this occurrence suppressed
      // in this process if its acknowledgement cannot be written to disk.
      console.error('Could not save reminder acknowledgement.', error);
    } finally {
      this.scheduleAll();
    }
  }
}

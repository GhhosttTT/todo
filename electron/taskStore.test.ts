import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RevisionConflictError, TaskStore } from './taskStore';

const directories: string[] = [];
function createStore(): TaskStore {
  const directory = mkdtempSync(join(tmpdir(), 'todo-store-'));
  directories.push(directory);
  return new TaskStore(join(directory, 'state.json'));
}

afterEach(() => {
  vi.useRealTimers();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('TaskStore', () => {
  it('defaults to the All view', () => {
    const store = createStore();
    expect(store.load().settings.selectedView).toBe('all');
  });

  it('preserves custom expanded bounds when they are usable', () => {
    const store = createStore();
    writeFileSync(store.stateFile, JSON.stringify({
      schemaVersion: 2,
      revision: 1,
      tasks: [],
      settings: { windowBounds: { x: 10, y: 20, width: 760, height: 1200 } },
    }), 'utf8');

    expect(store.load().settings.windowBounds).toMatchObject({ x: 10, y: 20, width: 760, height: 1200 });
  });

  it('clamps undersized compact bounds while keeping separate layout state', async () => {
    const store = createStore();
    const loaded = store.load();
    const changed = await store.updateSettings(loaded.revision, {
      layoutMode: 'compact',
      compactWindowBounds: { x: 1320, y: 180, width: 120, height: 240 },
    });

    expect(changed.settings.layoutMode).toBe('compact');
    expect(changed.settings.compactWindowBounds).toMatchObject({ x: 1320, y: 180, width: 360, height: 480 });
    expect(new TaskStore(store.stateFile).load().settings.compactWindowBounds).toMatchObject({ x: 1320, y: 180, width: 360, height: 480 });
  });

  it('persists resized compact bounds independently from expanded bounds', async () => {
    const store = createStore();
    const loaded = store.load();
    const changed = await store.updateSettings(loaded.revision, {
      layoutMode: 'compact',
      compactWindowBounds: { x: 1320, y: 180, width: 460, height: 700 },
    });

    expect(changed.settings.compactWindowBounds).toMatchObject({ x: 1320, y: 180, width: 460, height: 700 });
    expect(changed.settings.windowBounds).toMatchObject({ width: 900, height: 620 });
    expect(new TaskStore(store.stateFile).load().settings.compactWindowBounds).toMatchObject({ x: 1320, y: 180, width: 460, height: 700 });
  });

  it('uses light theme by default and persists a dark theme choice', async () => {
    const store = createStore();
    expect(store.load().settings.theme).toBe('light');

    await store.updateSettings(0, { theme: 'dark' });
    expect(new TaskStore(store.stateFile).load().settings.theme).toBe('dark');
  });

  it('persists reminder notification timeout preference', async () => {
    const store = createStore();
    const loaded = store.load();

    await store.updateSettings(loaded.revision, { notificationTimeoutType: 'custom', notificationDurationSeconds: 45 });

    expect(new TaskStore(store.stateFile).load().settings).toMatchObject({
      notificationTimeoutType: 'custom',
      notificationDurationSeconds: 45,
    });
  });

  it('rejects a concurrent stale edit without overwriting the first saved task', async () => {
    const store = createStore();
    const revision = store.load().revision;
    const first = store.createTask(revision, { title: 'first' });
    const second = store.createTask(revision, { title: 'stale' });

    await expect(second).rejects.toBeInstanceOf(RevisionConflictError);
    const saved = await first;
    expect(saved.tasks.map(task => task.title)).toEqual(['first']);
    const retried = await store.createTask(saved.revision, { title: 'retried' });
    expect(retried.revision).toBe(revision + 2);
    expect(new TaskStore(store.stateFile).load().tasks.map(task => task.title)).toEqual(['first', 'retried']);
  });

  it('records a background reminder after an already queued user edit', async () => {
    const store = createStore();
    store.load();
    const remindAt = '2026-07-13T09:30:00.000Z';
    const initial = await store.createTask(0, { title: 'reminder', remindAt });
    const edit = store.createTask(initial.revision, { title: 'second task' });
    const notify = store.markReminderNotified(initial.tasks[0].id, remindAt);

    await edit;
    const latest = await notify;
    expect(latest.tasks.map(task => task.title)).toEqual(['reminder', 'second task']);
    expect(latest.tasks[0].notifiedAt).toBeTruthy();
    expect(new TaskStore(store.stateFile).load().revision).toBe(initial.revision + 2);
  });

  it('persists mutations and reloads them', async () => {
    const store = createStore();
    store.load();
    const changed = await store.createTask(0, { title: 'Persistent task', dueDate: '2026-07-13', remindAt: '2026-07-13T09:30:00.000Z' });
    expect(changed.revision).toBe(1);

    const reloaded = new TaskStore(store.stateFile).load();
    expect(reloaded.tasks[0].title).toBe('Persistent task');
    expect(reloaded.tasks[0].remindAt).toBe('2026-07-13T09:30:00.000Z');
    expect(reloaded.revision).toBe(1);
  });

  it('marks reminders notified and resets notification state when reminder time changes', async () => {
    const store = createStore();
    store.load();
    const created = await store.createTask(0, { title: 'Reminder', remindAt: '2026-07-13T09:30:00.000Z' });
    const task = created.tasks[0];

    const notified = await store.markReminderNotified(task.id, '2026-07-13T09:30:00.000Z');
    expect(notified.tasks[0].notifiedAt).toEqual(expect.any(String));

    const changed = await store.updateTask(notified.revision, { id: task.id, remindAt: '2026-07-13T10:30:00.000Z' });
    expect(changed.tasks[0].remindAt).toBe('2026-07-13T10:30:00.000Z');
    expect(changed.tasks[0].notifiedAt).toBeNull();
  });

  it('creates the next occurrence when a recurring task is completed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-10T03:00:00.000Z'));
    const store = createStore();
    store.load();
    const created = await store.createTask(0, {
      title: 'Daily review',
      dueDate: '2026-08-10',
      remindAt: '2026-08-10T02:00:00.000Z',
      recurrence: 'daily',
    });

    const completed = await store.setCompleted(created.revision, created.tasks[0].id, true);

    expect(completed.tasks).toHaveLength(2);
    expect(completed.tasks[0]).toMatchObject({ completedAt: expect.any(String), recurrence: 'daily' });
    expect(completed.tasks[1]).toMatchObject({
      title: 'Daily review',
      dueDate: '2026-08-11',
      remindAt: '2026-08-11T02:00:00.000Z',
      recurrence: 'daily',
      recurrenceId: completed.tasks[0].recurrenceId,
      completedAt: null,
      notifiedAt: null,
    });
  });

  it('creates the next occurrence when a recurring reminder is notified even if it is not completed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-10T03:00:00.000Z'));
    const store = createStore();
    store.load();
    const created = await store.createTask(0, {
      title: 'Weekly reminder',
      dueDate: '2026-08-10',
      remindAt: '2026-08-10T02:00:00.000Z',
      recurrence: 'weekly',
    });

    const notified = await store.markReminderNotified(created.tasks[0].id, '2026-08-10T02:00:00.000Z');

    expect(notified.tasks).toHaveLength(2);
    expect(notified.tasks[0]).toMatchObject({ completedAt: null, notifiedAt: expect.any(String) });
    expect(notified.tasks[1]).toMatchObject({
      dueDate: '2026-08-17',
      remindAt: '2026-08-17T02:00:00.000Z',
      recurrence: 'weekly',
      completedAt: null,
      notifiedAt: null,
    });
  });

  it('rejects stale revisions', async () => {
    const store = createStore();
    store.load();
    await store.createTask(0, { title: 'First' });
    await expect(store.createTask(0, { title: 'Stale' })).rejects.toBeInstanceOf(RevisionConflictError);
  });

  it('uses a valid backup when the main file is damaged', async () => {
    const store = createStore();
    store.load();
    await store.createTask(0, { title: 'One' });
    await store.createTask(1, { title: 'Two' });
    writeFileSync(store.stateFile, '{broken', 'utf8');
    const recovered = new TaskStore(store.stateFile).load();
    expect(recovered.tasks.map(({ title }) => title)).toEqual(['One']);
    expect(recovered.recoveryMessage).toContain('备份');
  });

  it('opens future schemas read-only without overwriting them', () => {
    const store = createStore();
    writeFileSync(store.stateFile, JSON.stringify({ schemaVersion: 99, revision: 2, tasks: [], settings: {} }), 'utf8');
    const before = readFileSync(store.stateFile, 'utf8');
    const loaded = store.load();
    expect(loaded.readOnly).toBe(true);
    expect(readFileSync(store.stateFile, 'utf8')).toBe(before);
  });
});

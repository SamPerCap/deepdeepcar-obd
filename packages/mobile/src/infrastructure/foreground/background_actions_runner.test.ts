import BackgroundService from 'react-native-background-actions';
import { colors } from '@/theme/tokens';
import { TRIP_TASK_NAME, backgroundActionsRunner, nonRejecting } from './background_actions_runner';

// The library is mocked globally in jest.setup.ts (native module).
const service = BackgroundService as unknown as {
  start: jest.Mock;
  stop: jest.Mock;
  updateNotification: jest.Mock;
  isRunning: jest.Mock;
};

beforeEach(() => {
  service.start.mockClear();
  service.stop.mockClear();
  service.updateNotification.mockClear();
  service.isRunning.mockReset();
  service.isRunning.mockReturnValue(false);
});

describe('backgroundActionsRunner (SPEC 0078 RF1)', () => {
  it('starts the service with the task name, texts, launcher icon and accent color', async () => {
    await backgroundActionsRunner.start({ title: 'T', text: 'X' }, async () => undefined);
    expect(service.start).toHaveBeenCalledTimes(1);
    const [, options] = service.start.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(options).toEqual({
      taskName: TRIP_TASK_NAME,
      taskTitle: 'T',
      taskDesc: 'X',
      taskIcon: { name: 'ic_launcher', type: 'mipmap' },
      color: colors.accent
    });
  });

  it('hands the library a task that never rejects', async () => {
    await backgroundActionsRunner.start({ title: 'T', text: 'X' }, async () => {
      throw new Error('trip failed');
    });
    const [task] = service.start.mock.calls[0] as [() => Promise<void>];
    await expect(task()).resolves.toBeUndefined();
  });

  it('nonRejecting runs the task to completion', async () => {
    const task = jest.fn(async () => undefined);
    await nonRejecting(task)();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('update and stop are no-ops while not running', async () => {
    await backgroundActionsRunner.update('hola');
    await backgroundActionsRunner.stop();
    expect(service.updateNotification).not.toHaveBeenCalled();
    expect(service.stop).not.toHaveBeenCalled();
    expect(backgroundActionsRunner.isRunning()).toBe(false);
  });

  it('update replaces only the text and stop stops while running', async () => {
    service.isRunning.mockReturnValue(true);
    await backgroundActionsRunner.update('hola');
    expect(service.updateNotification).toHaveBeenCalledWith({ taskDesc: 'hola' });
    await backgroundActionsRunner.stop();
    expect(service.stop).toHaveBeenCalledTimes(1);
    expect(backgroundActionsRunner.isRunning()).toBe(true);
  });
});

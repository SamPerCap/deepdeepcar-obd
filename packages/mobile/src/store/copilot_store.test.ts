import { useCopilotStore } from './copilot_store';

beforeEach(() => useCopilotStore.setState({ enabled: false }));

describe('copilot_store (SPEC 0060)', () => {
  it('is off by default', () => {
    expect(useCopilotStore.getState().enabled).toBe(false);
  });
  it('toggle flips the mode', () => {
    useCopilotStore.getState().toggle();
    expect(useCopilotStore.getState().enabled).toBe(true);
    useCopilotStore.getState().toggle();
    expect(useCopilotStore.getState().enabled).toBe(false);
  });
  it('reset turns it off', () => {
    useCopilotStore.getState().toggle();
    useCopilotStore.getState().reset();
    expect(useCopilotStore.getState().enabled).toBe(false);
  });
});

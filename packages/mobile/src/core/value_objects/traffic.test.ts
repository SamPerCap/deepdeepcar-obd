import { worstTraffic } from './traffic';

describe('worstTraffic (UI step 5b)', () => {
  it('problem outranks everything', () => expect(worstTraffic(['green', 'grey', 'amber', 'red'])).toBe('red'));
  it('check outranks unavailable and correct', () => expect(worstTraffic(['green', 'grey', 'amber'])).toBe('amber'));
  it('a missing datum prevents the correct verdict', () => expect(worstTraffic(['green', 'green', 'grey'])).toBe('grey'));
  it('all correct is correct', () => expect(worstTraffic(['green', 'green'])).toBe('green'));
  it('with no checks there is no verdict', () => expect(worstTraffic([])).toBe('grey'));
});

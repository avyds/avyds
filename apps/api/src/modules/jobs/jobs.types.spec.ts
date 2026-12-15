import { normalizeForecastRequest, readJobRequestSummary } from './jobs.types';

const BASE = {
  market: 'crypto',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 500,
  session: 'utc',
};

describe('jobs request normalization', () => {
  it('keeps the optional strategy id', () => {
    const request = normalizeForecastRequest({
      ...BASE,
      strategy: 'technicalview_no_ai',
    });

    expect(request.strategy).toBe('technicalview_no_ai');
    expect(readJobRequestSummary(request).strategy).toBe('technicalview_no_ai');
  });

  it('accepts the 12h timeframe used by Alireza strategies', () => {
    expect(
      normalizeForecastRequest({ ...BASE, timeframe: '12h' }).timeframe,
    ).toBe('12h');
  });

  it('rejects an unsafe strategy id', () => {
    expect(() =>
      normalizeForecastRequest({ ...BASE, strategy: '../escape' }),
    ).toThrow('invalid forecast request');
  });
});

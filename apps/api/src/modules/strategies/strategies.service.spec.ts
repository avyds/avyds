import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { StrategiesService } from './strategies.service';

const CATALOG_DIR = resolve(__dirname, '../../../../../config');

function service(): StrategiesService {
  return new StrategiesService({
    get: (key: string) =>
      key === 'STRATEGY_CATALOG_PATH'
        ? resolve(CATALOG_DIR, 'strategy_catalog.json')
        : undefined,
  } as ConfigService);
}

describe('StrategiesService', () => {
  it('reads the canonical catalog and maps snake_case fields', () => {
    const strategies = service().list();

    expect(strategies).toHaveLength(15);
    const technical = strategies.find(
      (item) => item.id === 'technicalview_no_ai',
    );

    expect(technical).toMatchObject({
      family: 'technicalview',
      defaultTimeframe: '4h',
      chartProfile: 'full',
      useMl: false,
    });
    expect(technical?.timeframes).toContain('1d');
  });
});

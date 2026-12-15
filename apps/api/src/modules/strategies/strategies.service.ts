import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StrategySummary } from './strategies.types';

interface CatalogEntry {
  id?: unknown;
  name?: unknown;
  family?: unknown;
  description?: unknown;
  timeframes?: unknown;
  default_timeframe?: unknown;
  chart_profile?: unknown;
  use_ml?: unknown;
  enabled?: unknown;
}

@Injectable()
export class StrategiesService {
  private cached: StrategySummary[] | null = null;

  constructor(private readonly config: ConfigService) {}

  private catalogPath(): string {
    const configured = this.config.get<string>('STRATEGY_CATALOG_PATH');
    if (configured !== undefined && configured.trim().length > 0) {
      return configured;
    }

    const candidates = [
      resolve(process.cwd(), '../../config/strategy_catalog.json'),
      resolve(process.cwd(), 'config/strategy_catalog.json'),
    ];
    const found = candidates.find((candidate) => existsSync(candidate));

    if (found === undefined) {
      throw new Error('strategy catalog file is missing');
    }

    return found;
  }

  list(): StrategySummary[] {
    if (this.cached) {
      return this.cached;
    }

    const raw = JSON.parse(readFileSync(this.catalogPath(), 'utf8')) as unknown;

    if (!Array.isArray(raw)) {
      throw new Error('strategy catalog must be an array');
    }

    const strategies: StrategySummary[] = [];

    for (const item of raw as CatalogEntry[]) {
      if (item.enabled !== true) {
        continue;
      }

      if (
        typeof item.id !== 'string' ||
        typeof item.name !== 'string' ||
        typeof item.family !== 'string' ||
        typeof item.description !== 'string' ||
        typeof item.default_timeframe !== 'string' ||
        typeof item.chart_profile !== 'string' ||
        !Array.isArray(item.timeframes) ||
        item.timeframes.some((value) => typeof value !== 'string')
      ) {
        throw new Error('strategy catalog entry is malformed');
      }

      strategies.push({
        id: item.id,
        name: item.name,
        family: item.family,
        description: item.description,
        timeframes: item.timeframes as string[],
        defaultTimeframe: item.default_timeframe,
        chartProfile: item.chart_profile,
        useMl: item.use_ml === true,
      });
    }

    this.cached = strategies;
    return strategies;
  }
}

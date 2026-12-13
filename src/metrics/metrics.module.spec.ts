import { Test } from '@nestjs/testing';
import { MetricsController } from './metrics.controller.js';
import { MetricsModule } from './metrics.module.js';

describe('MetricsModule', () => {
  it('registra el controlador de métricas', async () => {
    const module = await Test.createTestingModule({ imports: [MetricsModule] }).compile();

    expect(module.get(MetricsController)).toBeInstanceOf(MetricsController);
  });
});

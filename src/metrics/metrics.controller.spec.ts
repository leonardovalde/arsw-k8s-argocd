import { Test, TestingModule } from '@nestjs/testing';
import { MetricsController } from './metrics.controller.js';

describe('MetricsController', () => {
  let controller: MetricsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MetricsController],
    }).compile();

    controller = module.get<MetricsController>(MetricsController);
  });

  it('expone métricas en formato Prometheus', async () => {
    const texto = await controller.metricas();

    expect(texto).toContain('http_request_duration_seconds');
    expect(texto).toContain('process_cpu_seconds_total');
  });
});

import { Controller, Get, Header } from '@nestjs/common';
import { registro } from './metricas.js';

@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('Content-Type', registro.contentType)
  metricas() {
    return registro.metrics();
  }
}

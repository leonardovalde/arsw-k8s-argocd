import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  // Kubernetes usa este endpoint como readiness y liveness probe.
  // APP_VERSION y APP_ENV los inyecta el chart de Helm (ConfigMap), así se ve
  // qué versión y qué entorno (dev/prod) atiende cada petición.
  @Get()
  check() {
    return {
      status: 'ok',
      version: process.env.APP_VERSION ?? 'local',
      entorno: process.env.APP_ENV ?? 'local',
      timestamp: new Date().toISOString(),
    };
  }
}

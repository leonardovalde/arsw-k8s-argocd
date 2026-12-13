import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { MetricsInterceptor } from './metrics.interceptor.js';
import { registro } from './metricas.js';

function contexto(ruta: string | undefined, statusCode = 200): ExecutionContext {
  const http = {
    getRequest: () => ({ method: 'GET', route: ruta ? { path: ruta } : undefined }),
    getResponse: () => ({ statusCode }),
  };
  return { switchToHttp: () => http } as unknown as ExecutionContext;
}

async function serie(route: string, status: number) {
  const metrica = await registro.getSingleMetric('http_request_duration_seconds')!.get();
  return metrica.values.find(
    (v) => v.metricName?.endsWith('_count') && v.labels.route === route && v.labels.status_code === status,
  )?.value;
}

describe('MetricsInterceptor', () => {
  const interceptor = new MetricsInterceptor();

  it('registra la ruta declarada y el código de la respuesta', async () => {
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await lastValueFrom(interceptor.intercept(contexto('/prueba/:id', 201), next));

    expect(await serie('/prueba/:id', 201)).toBe(1);
  });

  it('registra el código del error cuando el handler falla', async () => {
    const next: CallHandler = { handle: () => throwError(() => ({ status: 404 })) };

    await expect(lastValueFrom(interceptor.intercept(contexto('/prueba-error'), next))).rejects.toEqual({ status: 404 });

    expect(await serie('/prueba-error', 404)).toBe(1);
  });

  it('usa 500 si el error no trae código y "desconocida" si no hay ruta', async () => {
    const next: CallHandler = { handle: () => throwError(() => new Error('falla')) };

    await expect(lastValueFrom(interceptor.intercept(contexto(undefined), next))).rejects.toThrow('falla');

    expect(await serie('desconocida', 500)).toBe(1);
  });
});

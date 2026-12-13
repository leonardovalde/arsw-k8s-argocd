import { collectDefaultMetrics, Histogram, Registry } from 'prom-client';

// Registro propio para no mezclar métricas entre pruebas
export const registro = new Registry();
registro.setDefaultLabels({ app: 'catalogo' });
collectDefaultMetrics({ register: registro });

export const duracionPeticiones = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de las peticiones HTTP en segundos',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.05, 0.1, 0.3, 0.5, 1, 2],
  registers: [registro],
});

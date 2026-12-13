import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { duracionPeticiones } from './metricas.js';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const peticion = context.switchToHttp().getRequest<Request>();
    // La ruta declarada (/productos/:id) y no la URL real, para no crear una serie por cada id
    const ruta = (peticion.route as { path?: string } | undefined)?.path ?? 'desconocida';
    const fin = duracionPeticiones.startTimer({ method: peticion.method, route: ruta });

    return next.handle().pipe(
      tap({
        next: () => fin({ status_code: context.switchToHttp().getResponse<Response>().statusCode }),
        error: (err: { status?: number }) => fin({ status_code: err.status ?? 500 }),
      }),
    );
  }
}

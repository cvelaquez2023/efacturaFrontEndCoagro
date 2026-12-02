import { IResponse } from "./../shared/api-models-base-interface";
import { Injectable } from "@angular/core";
import {
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpInterceptor,
  HttpErrorResponse,
  HttpContextToken,
} from "@angular/common/http";
import { catchError, finalize, Observable, throwError, timeout } from "rxjs";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { NgxUiLoaderService } from "ngx-ui-loader";

const REQUEST_TIMEOUT_MS = 20000;

/** Tiempo máximo de espera de una petición; los procesos largos (cargas FR) lo amplían con
 *  `new HttpContext().set(TIEMPO_ESPERA_HTTP, ms)`. */
export const TIEMPO_ESPERA_HTTP = new HttpContextToken<number>(() => REQUEST_TIMEOUT_MS);

/** Peticiones de fondo (p. ej. cientos de búsquedas al subir una plantilla) que NO deben encender el
 *  cargador de pantalla completa: `new HttpContext().set(SIN_CARGADOR, true)`. */
export const SIN_CARGADOR = new HttpContextToken<boolean>(() => false);

/** Peticiones opcionales que tienen su propio plan B (p. ej. un catálogo que el servidor aún no tiene):
 *  si fallan no se muestra el aviso rojo. `new HttpContext().set(SIN_AVISO_ERROR, true)`. */
export const SIN_AVISO_ERROR = new HttpContextToken<boolean>(() => false);

/** Espera antes de quitar el cargador: si en ese tiempo sale otra petición (paginación, catálogos
 *  en cadena) el cargador sigue visible en vez de apagarse y volver a encenderse. */
const ESPERA_CIERRE_CARGADOR_MS = 250;

@Injectable()
export class ErrorApiInterceptor implements HttpInterceptor {
  /** Peticiones con cargador en curso: se muestra una sola vez mientras haya alguna pendiente. */
  private _pendientes = 0;
  private _cierre: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private _snotifyService: SnotifyService,
    private _ngxService: NgxUiLoaderService
  ) {}

  intercept(
    request: HttpRequest<unknown>,
    next: HttpHandler
  ): Observable<HttpEvent<unknown>> {
    const conCargador = !request.context.get(SIN_CARGADOR);
    if (conCargador) this._abrirCargador();

    return next.handle(request).pipe(
      timeout(request.context.get(TIEMPO_ESPERA_HTTP)),
      finalize(() => {
        if (conCargador) this._cerrarCargador();
      }),
      catchError((error: unknown) =>
        request.context.get(SIN_AVISO_ERROR) ? throwError(() => error) : this._errorHandler(error)
      )
    );
  }
  private _abrirCargador(): void {
    if (this._cierre) {
      clearTimeout(this._cierre);
      this._cierre = null;
    }
    if (this._pendientes++ === 0) this._ngxService.start();
  }

  private _cerrarCargador(): void {
    this._pendientes = Math.max(0, this._pendientes - 1);
    if (this._pendientes > 0 || this._cierre) return;
    this._cierre = setTimeout(() => {
      this._cierre = null;
      if (this._pendientes === 0) this._ngxService.stop();
    }, ESPERA_CIERRE_CARGADOR_MS);
  }

  private _errorHandler(error: unknown): Observable<never> {
    if (error instanceof HttpErrorResponse) {
      this.errorsHttpClient(error);
    } else {
      this._snotifyService.error(
        "No se pudo conectar con el servidor. Verifique su conexión o intente nuevamente.",
        {
          position: SnotifyPosition.rightTop,
        }
      );
    }
    return throwError(() => error);
  }
  private errorsHttpClient(httpErrorResponse: HttpErrorResponse): void {
    switch (httpErrorResponse.status) {
      case 0:
      case 500:
        this._snotifyService.error(
          "Ups,ocurrio un error inesperado, intenta nuevamente.",
          {
            position: SnotifyPosition.rightTop,
          }
        );
        break;
      case 404:
        this._snotifyService.error("No encontramos lo que solicitabas.", {
          position: SnotifyPosition.rightTop,
        });
        break;
      case 401:
        {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          const responseError: IResponse = httpErrorResponse.error;
          if (responseError && responseError.errors) {
            responseError.errors.forEach((message) => {
              this._snotifyService.error(message, "Error", {
                position: SnotifyPosition.rightTop,
              });
            });
          }
        }

        break;
      default:
        break;
    }
  }
}

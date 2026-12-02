import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { Observable, of } from "rxjs";
import { catchError } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { IResponse, IResponsePaginada } from "@app/shared/api-models-base-interface";
import { IDetalleNotaCredito, IFiltroNotaCredito, INotaCredito } from "../model/nota-credito-model-interface";

const URL_NOTA_CREDITO = environment.host + "/fr/notaCredito";

/** Cliente de solo lectura de /fr/notaCredito (ver nota-credito-model-interface.ts). */
@Injectable({
  providedIn: "root",
})
export class NotaCreditoApiService {
  /**
   * true cuando el backend tenga PUT /fr/notaCredito/:cia/:ruta/:notaCredito/aprobar y devuelva
   * APROBADO / APROBADO_POR / FECHA_APROBACION (y la sync los mande a la app). Mientras tanto el
   * botón "Aprobar" se ve deshabilitado.
   */
  static readonly APROBACION_DISPONIBLE: boolean = false;

  constructor(private _http: HttpClient) {}

  /** Aprueba la nota de crédito (el vendedor ve el cambio en la app al sincronizar). */
  aprobar(n: Pick<INotaCredito, "COD_CIA" | "COD_ZON" | "NUM_DEV">): Observable<IResponse<unknown>> {
    const url = [URL_NOTA_CREDITO, n.COD_CIA, n.COD_ZON, n.NUM_DEV].map((p, i) => (i ? encodeURIComponent(p) : p)).join("/");
    return this._http.put<IResponse<unknown>>(`${url}/aprobar`, { aprobado: "S" });
  }

  /** GET /fr/notaCredito?ruta&cliente&notaCredito&referencia&desde&hasta&page&limit (más recientes primero). */
  listar(filtro: IFiltroNotaCredito, page: number, limit: number): Observable<IResponsePaginada<INotaCredito[]>> {
    let params = new HttpParams().set("page", page).set("limit", limit);
    (Object.keys(filtro) as (keyof IFiltroNotaCredito)[]).forEach((k) => {
      const valor = String(filtro[k] ?? "").trim();
      if (valor) params = params.set(k, valor);
    });
    return this._http.get<IResponsePaginada<INotaCredito[]>>(URL_NOTA_CREDITO, { params }).pipe(
      catchError(() =>
        of({
          success: false,
          errors: ["No se pudo consultar las notas de crédito"],
          result: [],
          pagination: { page, limit, total: 0, totalPages: 1 },
        })
      )
    );
  }

  /** GET /fr/notaCredito/:cia/:ruta/:notaCredito : encabezado + líneas. */
  detalle(n: Pick<INotaCredito, "COD_CIA" | "COD_ZON" | "NUM_DEV">): Observable<IResponse<IDetalleNotaCredito>> {
    const url = [URL_NOTA_CREDITO, n.COD_CIA, n.COD_ZON, n.NUM_DEV].map((p, i) => (i ? encodeURIComponent(p) : p)).join("/");
    return this._http.get<IResponse<IDetalleNotaCredito>>(url).pipe(
      catchError(() =>
        of({
          success: false,
          errors: ["No se pudo consultar la nota de crédito"],
          result: null as unknown as IDetalleNotaCredito,
        })
      )
    );
  }
}

import { EMPTY, Observable } from "rxjs";
import { expand, reduce } from "rxjs/operators";
import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { environment } from "src/environments/environment";
import { IResponse, IResponsePaginada } from "@app/shared/api-models-base-interface";
import {
  ICreateRutaAsignadaModel,
  IResponseRutaAsignada,
} from "../model/asignacion-ruta-model-interface";

const URL_RUTA_ASIGNADA = environment.host + "/fr/rutaAsignadaRt";
/** Máximo que acepta el backend por página (utils/paginacion.js). */
const LIMIT_PAGINA = 100;

/**
 * Cabecera de Asignación de Ruta (agente, handheld, grupo artículo y bodega asignados a una
 * ruta ya existente en rutaRt). Relación 1:1: cada ruta tiene a lo sumo una fila (PK = RUTA).
 */
@Injectable({
  providedIn: "root",
})
export class RutaAsignadaApiService {
  constructor(private _httpClient: HttpClient) {}

  /** GET /fr/rutaAsignadaRt pagina (20 por defecto). Antes se pedía solo la primera página y, al
   *  pasar de 20 asignaciones, las más nuevas (p. ej. RJB, RJA) no salían en Asignación de Rutas
   *  aunque sí existían. Se recorren todas las páginas y se devuelve la lista completa. */
  getRutasAsignadas(): Observable<IResponse<IResponseRutaAsignada[]>> {
    const pagina = (page: number) =>
      this._httpClient.get<IResponsePaginada<IResponseRutaAsignada[]>>(
        URL_RUTA_ASIGNADA,
        { params: new HttpParams().set("page", page).set("limit", LIMIT_PAGINA) }
      );
    return pagina(1).pipe(
      expand((response) =>
        response.success &&
        response.pagination &&
        response.pagination.page < response.pagination.totalPages
          ? pagina(response.pagination.page + 1)
          : EMPTY
      ),
      reduce(
        (acumulado: IResponse<IResponseRutaAsignada[]>, response) => ({
          success: acumulado.success && response.success,
          errors: response.success
            ? acumulado.errors
            : [...acumulado.errors, ...(response.errors || [])],
          result: response.success
            ? acumulado.result.concat(response.result || [])
            : acumulado.result,
        }),
        { success: true, errors: [] as string[], result: [] as IResponseRutaAsignada[] }
      )
    );
  }
  createRutaAsignada(
    data: ICreateRutaAsignadaModel
  ): Observable<IResponse<IResponseRutaAsignada>> {
    return this._httpClient.post<IResponse<IResponseRutaAsignada>>(
      URL_RUTA_ASIGNADA,
      data
    );
  }
  updateRutaAsignada(
    ruta: string,
    data: Omit<ICreateRutaAsignadaModel, "ruta">
  ): Observable<IResponse<number>> {
    const url = URL_RUTA_ASIGNADA + "/" + encodeURIComponent(ruta);
    return this._httpClient.put<IResponse<number>>(url, data);
  }
  deleteRutaAsignada(ruta: string): Observable<IResponse<number>> {
    const url = URL_RUTA_ASIGNADA + "/" + encodeURIComponent(ruta);
    return this._httpClient.delete<IResponse<number>>(url);
  }
}

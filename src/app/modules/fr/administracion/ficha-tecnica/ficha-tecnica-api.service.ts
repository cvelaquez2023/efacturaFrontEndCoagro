import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { Observable, of } from "rxjs";
import { catchError } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { IResponse, IResponsePaginada } from "@app/shared/api-models-base-interface";
import { IFichaArticulo, IResultadoSubida } from "./ficha-tecnica.model";

const URL_FICHA = environment.host + "/fr/fichaArticulo";

/** Cliente de /fr/fichaArticulo (ver ficha-tecnica.model.ts). */
@Injectable({
  providedIn: "root",
})
export class FichaTecnicaApiService {
  constructor(private _http: HttpClient) {}

  /** GET /fr/fichaArticulo?q=&page=&limit= : artículos que tienen ficha. */
  listar(q: string, page: number, limit: number): Observable<IResponsePaginada<IFichaArticulo[]>> {
    let params = new HttpParams().set("page", page).set("limit", limit);
    if (q.trim()) params = params.set("q", q.trim());
    return this._http.get<IResponsePaginada<IFichaArticulo[]>>(URL_FICHA, { params });
  }

  /** POST /fr/fichaArticulo/:articulo (multipart, campo "archivo"): sube o reemplaza. */
  subir(articulo: string, archivo: File): Observable<IResponse<IResultadoSubida>> {
    const datos = new FormData();
    datos.append("archivo", archivo, archivo.name);
    return this._http
      .post<IResponse<IResultadoSubida>>(`${URL_FICHA}/${encodeURIComponent(articulo)}`, datos)
      .pipe(
        catchError(() =>
          of({ success: false, errors: ["No se pudo subir la ficha técnica"], result: null as unknown as IResultadoSubida })
        )
      );
  }

  /** GET /fr/fichaArticulo/:articulo/pdf[?descargar=1] como Blob (el endpoint pide sesión). */
  pdf(articulo: string, descargar = false): Observable<Blob> {
    let params = new HttpParams();
    if (descargar) params = params.set("descargar", "1");
    return this._http.get(`${URL_FICHA}/${encodeURIComponent(articulo)}/pdf`, { params, responseType: "blob" });
  }

  /** DELETE /fr/fichaArticulo/:articulo */
  eliminar(articulo: string): Observable<IResponse<{ ARTICULO: string }>> {
    return this._http.delete<IResponse<{ ARTICULO: string }>>(`${URL_FICHA}/${encodeURIComponent(articulo)}`);
  }
}

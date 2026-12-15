import { HttpClient, HttpContext, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { environment } from "src/environments/environment";
import { IResponse, IResponsePaginada } from "@app/shared/api-models-base-interface";
import { SIN_CARGADOR, TIEMPO_ESPERA_HTTP } from "@app/interceptors/error-api.interceptor";
import { IClienteErpBusqueda, IClientePotencial, IConversionPotencial, IFiltroClientePotencial } from "./clientes-potenciales.model";

const URL_POTENCIAL = environment.host + "/fr/clientePotencial";
const URL_CLIENTE_ERP = environment.host + "/fr/clienteErp";
/** Convertir ejecuta al final la carga a la app (15–30 s): se da margen de sobra. */
const ESPERA_CONVERTIR_MS = 120000;

/** Clientes potenciales que registran los vendedores desde la app (GET/PUT/DELETE /fr/clientePotencial). */
@Injectable({ providedIn: "root" })
export class ClientesPotencialesApiService {
  constructor(private _http: HttpClient) {}

  lista(filtro: IFiltroClientePotencial, page: number, limit: number): Observable<IResponsePaginada<IClientePotencial[]>> {
    let params = new HttpParams().set("page", page).set("limit", limit);
    Object.entries(filtro).forEach(([k, v]) => {
      if (v !== null && v !== undefined && String(v).trim() !== "") params = params.set(k, String(v).trim());
    });
    return this._http.get<IResponsePaginada<IClientePotencial[]>>(URL_POTENCIAL, { params });
  }

  uno(codClt: string): Observable<IResponse<IClientePotencial>> {
    return this._http.get<IResponse<IClientePotencial>>(`${URL_POTENCIAL}/${encodeURIComponent(codClt)}`);
  }

  convertir(codClt: string, cliente: string): Observable<IResponse<IConversionPotencial> & { aviso?: string }> {
    return this._http.put<IResponse<IConversionPotencial> & { aviso?: string }>(
      `${URL_POTENCIAL}/${encodeURIComponent(codClt)}/convertir`,
      { cliente },
      { context: new HttpContext().set(TIEMPO_ESPERA_HTTP, ESPERA_CONVERTIR_MS) }
    );
  }

  rechazar(codClt: string): Observable<IResponse<{ COD_CLT: string; rechazado: boolean }>> {
    return this._http.delete<IResponse<{ COD_CLT: string; rechazado: boolean }>>(`${URL_POTENCIAL}/${encodeURIComponent(codClt)}`);
  }

  /** Búsqueda de clientes activos del ERP para elegir el código real (sin cargador de pantalla completa). */
  buscarClienteErp(q: string): Observable<IResponsePaginada<IClienteErpBusqueda[]>> {
    const params = new HttpParams().set("q", q).set("activo", "S").set("page", 1).set("limit", 20);
    return this._http.get<IResponsePaginada<IClienteErpBusqueda[]>>(URL_CLIENTE_ERP, {
      params,
      context: new HttpContext().set(SIN_CARGADOR, true),
    });
  }
}

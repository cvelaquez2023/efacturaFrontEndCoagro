import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { EMPTY, Observable, of } from "rxjs";
import { catchError, expand, map, reduce, shareReplay } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { IResponsePaginada } from "@app/shared/api-models-base-interface";
import { CatalogosComercialesService } from "../condiciones-comerciales-shared/catalogos-comerciales.service";
import { ICodigoNombre } from "../condiciones-comerciales-shared/condiciones-comerciales.model";

const URL_ARTICULO_ERP = environment.host + "/fr/articuloErp";
/** Máximo que acepta el backend por página (utils/paginacion.js). */
const LIMIT = 100;

/** Artículo con su familia (CINCOH.ARTICULO.CLASIFICACION_1) y su línea (CLASIFICACION_3). */
export interface IArticuloClasif {
  codigo: string;
  descripcion: string;
  familia: string;
  linea: string;
}

/**
 * Nombres de las familias (CINCOH.CLASIFICACION, AGRUPACION 1). No hay endpoint para esa agrupación
 * (GET /fr/lineaArticulo solo trae la 3), así que se dejan aquí; una familia nueva se muestra con su código.
 */
const NOMBRES_FAMILIA: Record<string, string> = {
  AGR: "AGRICOLA",
  VET: "VETERINARIA",
  VETERINARIA: "VETERINARIA (2)",
  PAPELERIA: "PAPELERIA",
  ARTICULOS: "ARTICULOS VARIOS",
  BOD: "PRODUCTOS BODEGA",
  CAJAS: "CORRUGADO (CAJAS VACIAS)",
  "ENVAES P.M": "ENVASES PLASTICOS Y METALICOS",
};

const limpio = (v: unknown): string => String(v ?? "").trim();

/**
 * Catálogo de artículos del ERP (GET /fr/articuloErp, todas las páginas) con familia y línea, para
 * filtrar y crear descuentos / bonificaciones por familia o por línea. Se lee una sola vez por sesión.
 */
@Injectable({ providedIn: "root" })
export class ArticulosClasificacionService {
  private _articulos$?: Observable<IArticuloClasif[]>;

  constructor(private _http: HttpClient, private _catalogos: CatalogosComercialesService) {}

  getArticulos(): Observable<IArticuloClasif[]> {
    if (!this._articulos$) {
      type Fila = { ARTICULO: string; DESCRIPCION: string; CLASIFICACION_1: string | null; CLASIFICACION_3: string | null };
      const pagina = (page: number) =>
        this._http.get<IResponsePaginada<Fila[]>>(URL_ARTICULO_ERP, {
          params: new HttpParams().set("page", page).set("limit", LIMIT),
        });
      this._articulos$ = pagina(1).pipe(
        expand((r) =>
          r.success && r.pagination && r.pagination.page < r.pagination.totalPages ? pagina(r.pagination.page + 1) : EMPTY
        ),
        reduce((acc, r) => acc.concat(r.success ? r.result || [] : []), [] as Fila[]),
        map((filas) =>
          filas.map((f) => ({
            codigo: limpio(f.ARTICULO),
            descripcion: limpio(f.DESCRIPCION),
            familia: limpio(f.CLASIFICACION_1),
            linea: limpio(f.CLASIFICACION_3),
          }))
        ),
        catchError(() => {
          this._articulos$ = undefined;
          return of([] as IArticuloClasif[]);
        }),
        shareReplay(1)
      );
    }
    return this._articulos$;
  }

  /** Familias que tienen artículos, con nombre. */
  getFamilias(): Observable<ICodigoNombre[]> {
    return this.getArticulos().pipe(
      map((arts) =>
        [...new Set(arts.map((a) => a.familia).filter(Boolean))]
          .map((codigo) => ({ codigo, nombre: NOMBRES_FAMILIA[codigo] || codigo }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre))
      )
    );
  }

  /** Líneas de artículo (GET /fr/lineaArticulo). */
  getLineas(): Observable<ICodigoNombre[]> {
    return this._catalogos.getLineas();
  }

  nombreFamilia(codigo: string): string {
    return NOMBRES_FAMILIA[codigo] || codigo;
  }
}

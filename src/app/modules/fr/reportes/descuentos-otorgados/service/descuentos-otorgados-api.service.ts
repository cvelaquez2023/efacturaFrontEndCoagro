import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { forkJoin, from, Observable, of } from "rxjs";
import { catchError, map, mergeMap, shareReplay, switchMap, toArray } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { IResponse, IResponsePaginada } from "@app/shared/api-models-base-interface";
import { ReportesFrApiService } from "../../shared/reportes-fr-api.service";
import { IPedidoReporte } from "../../shared/reportes-fr-model-interface";

const URL_PEDIDO = environment.host + "/fr/pedido";
const URL_ARTICULO_ERP = environment.host + "/fr/articuloErp";
const URL_METAS = environment.host + "/fr/metaVentaProducto";
/** Peticiones simultáneas al leer detalles de pedidos y artículos. */
const CONCURRENCIA = 4;

/** Nombres de las familias del ERP (CINCOH.CLASIFICACION, AGRUPACION 1), que se usan como línea
 *  cuando el artículo no tiene meta (mismo criterio que GET /fr/metaVentaProducto/ventasDiarias). */
const FAMILIAS: Record<string, string> = {
  AGR: "AGRICOLA",
  VET: "VETERINARIA",
  VETERINARIA: "VETERINARIA",
  PAPELERIA: "PAPELERIA",
  ARTICULOS: "ARTICULOS VARIOS",
  BOD: "PRODUCTOS BODEGA",
  CAJAS: "CORRUGADO (CAJAS VACIAS)",
  "ENVAES P.M": "ENVASES PLASTICOS Y METALICOS",
};

const limpio = (v: unknown): string => String(v ?? "").trim();
const num = (v: unknown): number => Number(v ?? 0) || 0;

/** Una línea de pedido (o el pedido completo) con descuento. */
export interface IDescuentoOtorgado {
  /** "Pedido" o "Cotización" (TIP_DOC 'C'). */
  tipoDoc: string;
  cia: string;
  pedido: string;
  /** YYYY-MM-DDTHH:mm (hora local). */
  fecha: string;
  ruta: string;
  rutaNombre: string;
  cliente: string;
  clienteNombre: string;
  /** Vacío en el descuento general del pedido (DESC1/DESC2 del encabezado). */
  articulo: string;
  descripcion: string;
  cantidad: number;
  /** Precio × cantidad antes del descuento. */
  montoBruto: number;
  porcDesc: number;
  montoDesc: number;
  lineaCodigo: string;
  lineaNombre: string;
  proveedorCodigo: string;
  proveedorNombre: string;
  /** De dónde salió la línea/proveedor: "Meta" (Metas de Venta) o "ERP" (artículo). */
  origen: string;
  enviadoErp: boolean;
}

interface ILineaPedido {
  COD_ART: string;
  DES_ART: string | null;
  CNT_MAX: number;
  MON_TOT: number;
  MON_DSC: number;
  POR_DSC_AP: number;
  BONIFICADA?: boolean;
}

interface IClasifArticulo {
  lineaCodigo: string;
  lineaNombre: string;
  proveedorCodigo: string;
  proveedorNombre: string;
  origen: string;
}

type IEncabezado = IPedidoReporte & {
  DESC1?: number | null;
  DESC2?: number | null;
  MONT_DESC1?: number | null;
  MONT_DESC2?: number | null;
};

/**
 * Descuentos otorgados en los pedidos de las handhelds (erpadmin.alFAC_ENC_PED / alFAC_DET_PED), por
 * línea de negocio o proveedor. Solo lectura y armado aquí con endpoints que ya existen:
 *  - GET /fr/pedido (encabezados) y GET /fr/pedido/:cia/:pedido (líneas, solo de los que tienen descuento).
 *  - Línea de negocio y proveedor del artículo: los de su meta (GET /fr/metaVentaProducto?articulo, la
 *    más reciente) y, si no tiene meta, los del ERP (GET /fr/articuloErp/:articulo: PROVEEDOR y
 *    CLASIFICACION_1 = familia). Es el mismo criterio de las ventas diarias del módulo de Metas.
 */
@Injectable({ providedIn: "root" })
export class DescuentosOtorgadosApiService {
  private _clasif = new Map<string, Observable<IClasifArticulo>>();

  constructor(private _http: HttpClient, private _reportes: ReportesFrApiService) {}

  getDescuentos(desde: string, hasta: string, ruta?: string): Observable<IDescuentoOtorgado[]> {
    return this._reportes.getPedidos({ desde, hasta, ruta: ruta || undefined }).pipe(
      map((pedidos) => (pedidos as IEncabezado[]).filter((p) => this._tieneDescuento(p))),
      switchMap((pedidos) =>
        pedidos.length
          ? from(pedidos).pipe(
              mergeMap((p) => this._lineas(p).pipe(map((lineas) => ({ p, lineas }))), CONCURRENCIA),
              toArray()
            )
          : of([])
      ),
      switchMap((detalles) => {
        const articulos = [
          ...new Set(detalles.flatMap((d) => d.lineas.map((l) => limpio(l.COD_ART))).filter(Boolean)),
        ];
        const clasif$ = articulos.length
          ? from(articulos).pipe(
              mergeMap((a) => this._clasificar(a).pipe(map((c) => [a, c] as const)), CONCURRENCIA),
              toArray(),
              map((pares) => new Map(pares))
            )
          : of(new Map<string, IClasifArticulo>());
        return clasif$.pipe(map((clasif) => this._filas(detalles, clasif)));
      })
    );
  }

  private _tieneDescuento(p: IEncabezado): boolean {
    return num(p.MON_DSC) > 0 || num(p.DESC1) > 0 || num(p.DESC2) > 0 || num(p.MONT_DESC1) > 0 || num(p.MONT_DESC2) > 0;
  }

  private _lineas(p: IEncabezado): Observable<ILineaPedido[]> {
    const url = `${URL_PEDIDO}/${encodeURIComponent(limpio(p.COD_CIA))}/${encodeURIComponent(limpio(p.NUM_PED))}`;
    return this._http.get<IResponse<{ lineas: ILineaPedido[] }>>(url).pipe(
      map((r) => (r.success && r.result?.lineas ? r.result.lineas : [])),
      catchError(() => of([] as ILineaPedido[]))
    );
  }

  /** Línea de negocio y proveedor del artículo (con caché). */
  private _clasificar(articulo: string): Observable<IClasifArticulo> {
    if (!this._clasif.has(articulo)) {
      type Meta = { Articulo: string; lineaNegocio?: { codigo: string; nombre: string }; proveedor?: { codigo: string; nombre: string } };
      type Art = { PROVEEDOR?: string | null; CLASIFICACION_1?: string | null };
      const meta$ = this._http
        .get<IResponsePaginada<Meta[]>>(URL_METAS, {
          params: new HttpParams().set("articulo", articulo).set("page", 1).set("limit", 100),
        })
        .pipe(
          // El filtro del backend es LIKE: se toma la meta del mismo código (vienen de la más nueva a la más vieja).
          map((r) => (r.success ? (r.result || []).find((m) => limpio(m.Articulo) === articulo) ?? null : null)),
          catchError(() => of(null))
        );
      const art$ = this._http.get<IResponse<Art | null>>(`${URL_ARTICULO_ERP}/${encodeURIComponent(articulo)}`).pipe(
        map((r) => (r.success ? r.result : null)),
        catchError(() => of(null))
      );
      this._clasif.set(
        articulo,
        forkJoin({ meta: meta$, art: art$ }).pipe(
          map(({ meta, art }) => {
            if (meta?.lineaNegocio?.codigo || meta?.proveedor?.codigo) {
              return {
                lineaCodigo: limpio(meta.lineaNegocio?.codigo),
                lineaNombre: limpio(meta.lineaNegocio?.nombre),
                proveedorCodigo: limpio(meta.proveedor?.codigo),
                proveedorNombre: limpio(meta.proveedor?.nombre),
                origen: "Meta",
              };
            }
            const familia = limpio(art?.CLASIFICACION_1);
            const proveedor = limpio(art?.PROVEEDOR);
            return {
              lineaCodigo: familia,
              lineaNombre: FAMILIAS[familia] || familia,
              proveedorCodigo: proveedor,
              proveedorNombre: proveedor,
              origen: "ERP",
            };
          }),
          // Se reutiliza el mismo resultado si el artículo sale en varios pedidos.
          shareReplay(1)
        )
      );
    }
    return this._clasif.get(articulo)!;
  }

  private _filas(
    detalles: { p: IEncabezado; lineas: ILineaPedido[] }[],
    clasif: Map<string, IClasifArticulo>
  ): IDescuentoOtorgado[] {
    const filas: IDescuentoOtorgado[] = [];
    const sinClasif: IClasifArticulo = { lineaCodigo: "", lineaNombre: "", proveedorCodigo: "", proveedorNombre: "", origen: "" };
    for (const { p, lineas } of detalles) {
      const base = {
        tipoDoc: limpio(p.TIP_DOC).toUpperCase() === "C" ? "Cotización" : "Pedido",
        cia: limpio(p.COD_CIA),
        pedido: limpio(p.NUM_PED),
        fecha: String(p.HOR_INI ?? p.FEC_PED ?? ""),
        ruta: limpio(p.COD_ZON),
        rutaNombre: limpio(p.RUTA_DESCRIPCION),
        cliente: limpio(p.COD_CLT),
        clienteNombre: limpio(p.CLIENTE_NOMBRE),
        enviadoErp: limpio(p.DOC_PRO).toUpperCase() === "S",
      };
      for (const l of lineas) {
        if (l.BONIFICADA || (num(l.MON_DSC) <= 0 && num(l.POR_DSC_AP) <= 0)) continue;
        const articulo = limpio(l.COD_ART);
        filas.push({
          ...base,
          articulo,
          descripcion: limpio(l.DES_ART),
          cantidad: num(l.CNT_MAX),
          montoBruto: num(l.MON_TOT),
          porcDesc: num(l.POR_DSC_AP),
          montoDesc: num(l.MON_DSC),
          ...(clasif.get(articulo) ?? sinClasif),
        });
      }
      // Descuento general del encabezado (en cascada sobre todo el pedido).
      const general = num(p.MONT_DESC1) + num(p.MONT_DESC2);
      if (general > 0 || num(p.DESC1) > 0 || num(p.DESC2) > 0) {
        filas.push({
          ...base,
          articulo: "",
          descripcion: "Descuento general del pedido",
          cantidad: 0,
          montoBruto: 0,
          porcDesc: num(p.DESC1) + num(p.DESC2),
          montoDesc: general,
          lineaCodigo: "",
          lineaNombre: "(todo el pedido)",
          proveedorCodigo: "",
          proveedorNombre: "(todo el pedido)",
          origen: "",
        });
      }
    }
    return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.pedido.localeCompare(b.pedido));
  }
}

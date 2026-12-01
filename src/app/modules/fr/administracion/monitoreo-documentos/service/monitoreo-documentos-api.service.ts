import { concat, forkJoin, Observable, of } from "rxjs";
import { map, reduce } from "rxjs/operators";
import { HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { environment } from "src/environments/environment";
import { ReportesFrApiService } from "../../../reportes/shared/reportes-fr-api.service";
import {
  IAgenteReporte,
  IRutaAsignadaReporte,
} from "../../../reportes/shared/reportes-fr-model-interface";
import {
  IFiltroMonitoreo,
  IFilaMonitoreo,
  TipoDocumentoMonitor,
} from "../model/monitoreo-documentos-model-interface";

const URL_NOTA_CREDITO = environment.host + "/fr/notaCredito";
const URL_DEPOSITO = environment.host + "/fr/deposito";
const URL_DOCUMENTOS_PAGADOS = environment.host + "/fr/deposito/documentos";
const URL_FACTURA_ERP = environment.host + "/fr/facturaErp";
/** /fr/facturaErp rechaza rangos de más de 31 días. */
const MAX_DIAS_FACTURA = 31;

/** Parte [desde, hasta] ('YYYY-MM-DD', ambas incluidas) en tramos de como máximo `dias` días. */
const tramosDeFechas = (desde: string, hasta: string, dias: number): [string, string][] => {
  const DIA = 24 * 60 * 60 * 1000;
  const aFecha = (s: string) => new Date(`${s}T00:00:00Z`).getTime();
  const aTexto = (t: number) => new Date(t).toISOString().slice(0, 10);
  const tramos: [string, string][] = [];
  const fin = aFecha(hasta);
  for (let ini = aFecha(desde); ini <= fin; ini += dias * DIA) {
    tramos.push([aTexto(ini), aTexto(Math.min(ini + (dias - 1) * DIA, fin))]);
  }
  return tramos;
};

const estadoFactura = (f: Record<string, unknown>): string =>
  txt(f["ANULADA"]) === "S" ? "Anulada" : txt(f["COBRADA"]) === "S" ? "Cobrada" : "Pendiente de cobro";

/** Fechas del backend 'YYYY-MM-DD HH:MM:SS' (hora local): con 'T' se toman como hora local. */
const fechaLocal = (v: unknown): string | null => (v ? String(v).replace(" ", "T") : null);
const txt = (v: unknown): string => String(v ?? "").trim();
const num = (v: unknown): number => Number(v ?? 0) || 0;

const ESTADOS_NC: Record<string, string> = { A: "Activa", N: "Anulada" };

/** Formas de pago de una línea de recibo (alCXC_DET_DEP) con monto. */
const formasDePago = (f: Record<string, unknown>): string =>
  [
    ["Efectivo", f["MON_EFE"]],
    ["Cheque", f["MON_CHE"]],
    ["Depósito", f["MON_DEP"]],
    ["Transferencia", f["MON_TRA"]],
  ]
    .filter(([, m]) => num(m) > 0)
    .map(([n]) => n)
    .join(", ");

interface IContextoMonitor {
  pasaFiltro: (ruta: string) => boolean;
  datosRuta: (ruta: string) => {
    AGENTE: string;
    AGENTE_NOMBRE: string;
    HANDHELD: string;
  };
}

/**
 * Datos del Monitor de Documentos. Hoy solo hay backend real para:
 *  - Rutas:   GET /fr/reporteVisita/resumen (jornada por ruta y día) + RUTA_ASIGNADA_RT (agente y
 *             handheld de la ruta) + AGENTE_ASOC_RT/vendedorErp (nombre del agente).
 *  - Pedidos: GET /fr/reporteVisita, visitas que registraron documento (VISITA.DOC_PRO). Cuando
 *             exista un endpoint de pedidos de FR (erpadmin.alFAC_ENC_PED) basta cambiar
 *             _getPedidos() por esa llamada; las columnas de la pestaña ya son las de un pedido.
 *  - Devoluciones: GET /fr/notaCredito (notas de crédito de la handheld, alFAC_ENC_DEV).
 *  - Cobros:       GET /fr/deposito/documentos (una fila por documento pagado en un recibo).
 *  - Depósitos:    GET /fr/deposito (recibos / depósitos, alCXC_ENC_DEP; van por handheld).
 *  - Facturas:     GET /fr/facturaErp (facturas del ERP, CINCOH.FACTURA; máx. 31 días por llamada).
 * Consignaciones, garantías y traspasos no tienen endpoint todavía: getDocumentos()
 * devuelve lista vacía y la pantalla lo indica como "pendiente backend".
 */
@Injectable({
  providedIn: "root",
})
export class MonitoreoDocumentosApiService {
  constructor(private _reportesApi: ReportesFrApiService) {}

  /** Tipos de documento que ya leen datos reales del backend. */
  readonly tiposConBackend: TipoDocumentoMonitor[] = [
    "rutas",
    "pedidos",
    "facturas",
    "devoluciones",
    "cobros",
    "depositos",
  ];

  getDocumentos(
    tipo: TipoDocumentoMonitor,
    filtro: IFiltroMonitoreo,
    rutasAsignadas: IRutaAsignadaReporte[],
    agentes: IAgenteReporte[]
  ): Observable<IFilaMonitoreo[]> {
    const contexto = this._contexto(filtro, rutasAsignadas, agentes);
    switch (tipo) {
      case "rutas":
        return this._getRutas(filtro, contexto);
      case "pedidos":
        return this._getPedidos(filtro, contexto);
      case "facturas":
        return this._getFacturas(filtro, rutasAsignadas, agentes);
      case "devoluciones":
        return this._getDevoluciones(filtro, contexto);
      case "cobros":
        return this._getCobros(filtro, contexto);
      case "depositos":
        return this._getDepositos(filtro, rutasAsignadas, agentes);
      default:
        return of([]);
    }
  }

  /** Cruza ruta -> (agente, handheld) y decide qué rutas pasan los filtros Handheld/Agente, que el
   *  backend de visitas no soporta (solo filtra por una ruta). */
  private _contexto(
    filtro: IFiltroMonitoreo,
    rutasAsignadas: IRutaAsignadaReporte[],
    agentes: IAgenteReporte[]
  ): IContextoMonitor {
    const asignada = new Map(
      rutasAsignadas.map((r) => [String(r.RUTA).trim(), r])
    );
    const nombreAgente = new Map(agentes.map((a) => [a.codigo, a.nombre]));
    const pasaFiltro = (ruta: string): boolean => {
      const a = asignada.get(String(ruta).trim());
      if (filtro.handheld && String(a?.HANDHELD ?? "").trim() !== filtro.handheld)
        return false;
      if (filtro.agente && String(a?.AGENTE ?? "").trim() !== filtro.agente)
        return false;
      return true;
    };
    const datosRuta = (ruta: string) => {
      const a = asignada.get(String(ruta).trim());
      const agente = String(a?.AGENTE ?? "").trim();
      return {
        AGENTE: agente,
        AGENTE_NOMBRE: nombreAgente.get(agente) ?? "",
        HANDHELD: String(a?.HANDHELD ?? "").trim(),
      };
    };
    return { pasaFiltro, datosRuta };
  }

  private _filtroVisita(filtro: IFiltroMonitoreo) {
    return {
      ruta: filtro.ruta || undefined,
      desde: filtro.fechaInicio || undefined,
      hasta: filtro.fechaFin || undefined,
    };
  }

  private _getRutas(
    filtro: IFiltroMonitoreo,
    ctx: IContextoMonitor
  ): Observable<IFilaMonitoreo[]> {
    return this._reportesApi
      .getResumenVisitas(this._filtroVisita(filtro), filtro.top)
      .pipe(
        map((filas) =>
          filas
            .filter((f) => ctx.pasaFiltro(f.RUTA))
            .map((f) => ({
              RUTA: f.RUTA,
              RUTA_DESCRIPCION: f.RUTA_DESCRIPCION ?? "",
              ...ctx.datosRuta(f.RUTA),
              // f.FECHA (CAST AS date) llega corrida un día por la zona horaria del driver;
              // la fecha se toma de PRIMERA_VISITA, que sí viene con hora completa.
              FECHA: f.PRIMERA_VISITA ?? f.FECHA,
              HORA_INICIO: f.PRIMERA_VISITA,
              HORA_FIN: f.ULTIMA_VISITA,
              TOTAL_VISITAS: f.TOTAL_VISITAS,
              CLIENTES_VISITADOS: f.CLIENTES_VISITADOS,
              VISITAS_CON_GPS: f.VISITAS_CON_GPS,
              DURACION_PROMEDIO_MIN: f.DURACION_PROMEDIO_MIN,
            }))
        )
      );
  }

  private _getPedidos(
    filtro: IFiltroMonitoreo,
    ctx: IContextoMonitor
  ): Observable<IFilaMonitoreo[]> {
    if (ReportesFrApiService.PEDIDOS_BACKEND_DISPONIBLE) {
      return forkJoin({
        pedidos: this._reportesApi.getPedidos(this._filtroVisita(filtro), filtro.top),
        visitas: this._reportesApi.getVisitas(this._filtroVisita(filtro)),
      }).pipe(
        map(({ pedidos, visitas }) => {
          const clave = (ruta: string, cliente: string) =>
            `${String(ruta).trim()}|${String(cliente).trim()}`;
          const nombre = new Map(
            visitas.map((v) => [String(v.CLIENTE).trim(), v.CLIENTE_NOMBRE ?? ""])
          );
          // Visita en la que se tomó el pedido: misma ruta+cliente con HOR_INI dentro de ella.
          const visitaDe = (ruta: string, cliente: string, hora: string) =>
            visitas.find(
              (v) =>
                clave(v.RUTA, v.CLIENTE) === clave(ruta, cliente) &&
                hora >= v.INICIO &&
                hora <= (v.FIN ?? v.INICIO)
            );
          return pedidos
            .filter((p) => ctx.pasaFiltro(p.COD_ZON))
            .map((p) => {
              const ruta = String(p.COD_ZON).trim();
              const cliente = String(p.COD_CLT).trim();
              const visita = visitaDe(ruta, cliente, p.HOR_INI ?? p.FEC_PED);
              return {
                RUTA: ruta,
                RUTA_DESCRIPCION: p.RUTA_DESCRIPCION ?? visita?.RUTA_DESCRIPCION ?? "",
                ...ctx.datosRuta(ruta),
                PEDIDO: String(p.NUM_PED).trim(),
                CLIENTE: cliente,
                CLIENTE_NOMBRE: p.CLIENTE_NOMBRE ?? nombre.get(cliente) ?? "",
                FECHA: p.HOR_INI ?? p.FEC_PED,
                HORA_INICIO: p.HOR_INI,
                HORA_FIN: p.HOR_FIN,
                TOTAL: p.MON_CIV,
                RAZON: visita?.RAZON_DESCRIPCION ?? visita?.RAZON ?? "",
                NOTAS: visita?.NOTAS ?? "",
              };
            });
        })
      );
    }
    return this._reportesApi
      .getVisitas(this._filtroVisita(filtro), filtro.top)
      .pipe(
        map((visitas) =>
          visitas
            .filter((v) => String(v.DOC_PRO ?? "").trim() !== "")
            .filter((v) => ctx.pasaFiltro(v.RUTA))
            .map((v) => ({
              RUTA: v.RUTA,
              RUTA_DESCRIPCION: v.RUTA_DESCRIPCION ?? "",
              ...ctx.datosRuta(v.RUTA),
              PEDIDO: String(v.DOC_PRO).trim(),
              CLIENTE: v.CLIENTE,
              CLIENTE_NOMBRE: v.CLIENTE_NOMBRE ?? "",
              FECHA: v.INICIO,
              HORA_INICIO: v.INICIO,
              HORA_FIN: v.FIN,
              RAZON: v.RAZON_DESCRIPCION ?? v.RAZON ?? "",
              NOTAS: v.NOTAS ?? "",
            }))
        )
      );
  }

  /** Filtros de fecha/ruta comunes a los GET de documentos. */
  private _params(filtro: IFiltroMonitoreo, conRuta = true): HttpParams {
    let p = new HttpParams();
    if (filtro.fechaInicio) p = p.set("desde", filtro.fechaInicio);
    if (filtro.fechaFin) p = p.set("hasta", filtro.fechaFin);
    if (conRuta && filtro.ruta) p = p.set("ruta", filtro.ruta);
    return p;
  }

  /** Notas de crédito (devoluciones) que envió la handheld. */
  private _getDevoluciones(filtro: IFiltroMonitoreo, ctx: IContextoMonitor): Observable<IFilaMonitoreo[]> {
    return this._reportesApi
      .getPaginado<Record<string, unknown>>(URL_NOTA_CREDITO, this._params(filtro), filtro.top)
      .pipe(
        map((filas) =>
          filas
            .filter((n) => ctx.pasaFiltro(txt(n["COD_ZON"])))
            .map((n) => ({
              RUTA: txt(n["COD_ZON"]),
              RUTA_DESCRIPCION: txt(n["RUTA_DESCRIPCION"]),
              ...ctx.datosRuta(txt(n["COD_ZON"])),
              DEVOLUCION: txt(n["NUM_DEV"]),
              FACTURA: txt(n["NUM_REF"]),
              CLIENTE: txt(n["COD_CLT"]),
              CLIENTE_NOMBRE: txt(n["CLIENTE_NOMBRE"]),
              FECHA: fechaLocal(n["FEC_DEV"]),
              MOTIVO: txt(n["MOTIVO"]) || txt(n["COD_MODIFICACION"]),
              MONTO: num(n["MON_SIV"]) + num(n["MON_IMP_VT"]),
              ESTADO: ESTADOS_NC[txt(n["EST_DEV"])] || txt(n["EST_DEV"]),
            }))
        )
      );
  }

  /** Documentos cobrados: una fila por documento pagado en un recibo de la handheld. */
  private _getCobros(filtro: IFiltroMonitoreo, ctx: IContextoMonitor): Observable<IFilaMonitoreo[]> {
    let params = this._params(filtro);
    if (filtro.handheld) params = params.set("handheld", filtro.handheld);
    return this._reportesApi
      .getPaginado<Record<string, unknown>>(URL_DOCUMENTOS_PAGADOS, params, filtro.top)
      .pipe(
        map((filas) =>
          filas
            .filter((d) => !txt(d["COD_ZON"]) || ctx.pasaFiltro(txt(d["COD_ZON"])))
            .map((d) => {
              const ruta = txt(d["COD_ZON"]);
              const datos = ctx.datosRuta(ruta);
              return {
                RUTA: ruta,
                RUTA_DESCRIPCION: "",
                ...datos,
                HANDHELD: txt(d["HANDHELD"]) || datos.HANDHELD,
                RECIBO: txt(d["NUM_DEP"]),
                DOCUMENTO: txt(d["NUM_DOC"]),
                CLIENTE: txt(d["COD_CLT"]),
                CLIENTE_NOMBRE: txt(d["NOM_CLT"]),
                FECHA: fechaLocal(d["FEC_DEP"]),
                TIPO_PAGO: formasDePago(d),
                MONTO: num(d["MONTO_PAGADO"]),
                ESTADO: txt(d["DOC_PRO"]) === "S" ? "Aplicado" : "Pendiente",
              };
            })
        )
      );
  }

  /** Recibos / depósitos. Van por handheld: la ruta, el agente y el filtro de ruta salen de las
   *  rutas asignadas a esa handheld. */
  private _getDepositos(
    filtro: IFiltroMonitoreo,
    rutasAsignadas: IRutaAsignadaReporte[],
    agentes: IAgenteReporte[]
  ): Observable<IFilaMonitoreo[]> {
    let params = this._params(filtro, false);
    if (filtro.handheld) params = params.set("handheld", filtro.handheld);
    const nombreAgente = new Map(agentes.map((a) => [a.codigo, a.nombre]));
    const rutasDe = (hh: string) => rutasAsignadas.filter((r) => txt(r.HANDHELD) === hh);
    return this._reportesApi.getPaginado<Record<string, unknown>>(URL_DEPOSITO, params, filtro.top).pipe(
      map((filas) =>
        filas
          .map((d) => {
            const hh = txt(d["HANDHELD"]);
            const rutas = rutasDe(hh);
            const agente = txt(rutas[0]?.AGENTE);
            return {
              rutas: rutas.map((r) => txt(r.RUTA)),
              fila: {
                RUTA: rutas.map((r) => txt(r.RUTA)).join(", "),
                RUTA_DESCRIPCION: "",
                AGENTE: agente,
                AGENTE_NOMBRE: nombreAgente.get(agente) ?? "",
                HANDHELD: hh,
                DEPOSITO: txt(d["NUM_DEP"]),
                BANCO: txt(d["COD_BCO"]),
                CUENTA: [txt(d["CTA_BCO"]), txt(d["NOM_CTA"])].filter(Boolean).join(" - "),
                FECHA: fechaLocal(d["FEC_DEP"]),
                LINEAS: num(d["LINEAS"]),
                TIPO_PAGO: formasDePago({
                  MON_EFE: d["TOTAL_EFE"],
                  MON_CHE: d["TOTAL_CHE"],
                  MON_DEP: d["TOTAL_DEP"],
                  MON_TRA: d["TOTAL_TRA"],
                }),
                MONTO: num(d["MON_DEP"]),
                ESTADO: txt(d["DOC_PRO"]) === "S" ? "Aplicado" : "Pendiente",
                NOTAS: txt(d["NOTAS"]),
              } as IFilaMonitoreo,
            };
          })
          .filter((x) => !filtro.ruta || x.rutas.includes(filtro.ruta))
          .filter((x) => !filtro.agente || x.fila["AGENTE"] === filtro.agente)
          .map((x) => x.fila)
      )
    );
  }

  /**
   * Facturas del ERP. CINCOH.FACTURA.RUTA es la ruta de Softland ("0083"), no la del módulo, así que
   * la factura se liga a las rutas del módulo por su VENDEDOR = agente asignado a la ruta
   * (RUTA_ASIGNADA_RT.AGENTE). Filtros Ruta/Handheld/Agente -> conjunto de vendedores; con uno solo
   * se filtra en el backend (?vendedor=), con varios en el navegador.
   */
  private _getFacturas(
    filtro: IFiltroMonitoreo,
    rutasAsignadas: IRutaAsignadaReporte[],
    agentes: IAgenteReporte[]
  ): Observable<IFilaMonitoreo[]> {
    const nombreAgente = new Map(agentes.map((a) => [a.codigo, a.nombre]));
    const rutasDeAgente = (ag: string) => rutasAsignadas.filter((r) => txt(r.AGENTE) === ag);

    let lista: string[] | null = null;
    const restringir = (valores: string[]) => {
      const s = new Set(valores.filter(Boolean));
      lista = lista ? lista.filter((v) => s.has(v)) : [...s];
    };
    if (filtro.ruta) restringir(rutasAsignadas.filter((r) => txt(r.RUTA) === filtro.ruta).map((r) => txt(r.AGENTE)));
    if (filtro.handheld)
      restringir(rutasAsignadas.filter((r) => txt(r.HANDHELD) === filtro.handheld).map((r) => txt(r.AGENTE)));
    if (filtro.agente) restringir([filtro.agente]);
    const vendedores = lista as string[] | null;
    if (vendedores && !vendedores.length) return of([]);

    const hoy = new Date().toISOString().slice(0, 10);
    const tramos = tramosDeFechas(filtro.fechaInicio || hoy, filtro.fechaFin || hoy, MAX_DIAS_FACTURA);
    const llamadas = tramos.map(([desde, hasta]) => {
      let p = new HttpParams().set("fechaInicio", desde).set("fechaFin", hasta);
      if (vendedores && vendedores.length === 1) p = p.set("vendedor", vendedores[0]);
      return this._reportesApi.getPaginado<Record<string, unknown>>(URL_FACTURA_ERP, p, filtro.top);
    });

    return concat(...llamadas).pipe(
      reduce((acc: Record<string, unknown>[], filas: Record<string, unknown>[]) => acc.concat(filas), []),
      map((filas) =>
        filas
          .filter((f) => !vendedores || vendedores.includes(txt(f["VENDEDOR"])))
          .slice(0, filtro.top || undefined)
          .map((f) => {
            const vendedor = txt(f["VENDEDOR"]);
            const rutas = rutasDeAgente(vendedor);
            const fecha = fechaLocal(f["FECHA"]);
            return {
              RUTA: rutas.map((r) => txt(r.RUTA)).join(", ") || `ERP ${txt(f["RUTA"])}`.trim(),
              RUTA_DESCRIPCION: rutas.length ? "" : "Ruta de Softland (vendedor sin ruta en el módulo)",
              AGENTE: vendedor,
              AGENTE_NOMBRE: nombreAgente.get(vendedor) ?? "",
              HANDHELD: [...new Set(rutas.map((r) => txt(r.HANDHELD)).filter(Boolean))].join(", "),
              FACTURA: txt(f["FACTURA"]),
              PEDIDO: txt(f["PEDIDO"]),
              CLIENTE: txt(f["CLIENTE"]),
              CLIENTE_NOMBRE: txt(f["NOMBRE_CLIENTE"]),
              FECHA: fecha,
              HORA: fecha,
              CONDICION_PAGO: txt(f["CONDICION_PAGO"]),
              DESCUENTO: num(f["MONTO_DESCUENTO1"]),
              MONTO: num(f["TOTAL_FACTURA"]),
              ESTADO: estadoFactura(f),
            } as IFilaMonitoreo;
          })
      )
    );
  }

  /** Catálogos para los filtros y para cruzar agente/handheld de cada ruta. */
  getCatalogos(): Observable<{
    rutasAsignadas: IRutaAsignadaReporte[];
    agentes: IAgenteReporte[];
  }> {
    return forkJoin({
      rutasAsignadas: this._reportesApi.getRutasAsignadas(),
      agentes: this._reportesApi.getAgentes(),
    });
  }
}

import { Injectable } from "@angular/core";
import { forkJoin, Observable, of } from "rxjs";
import { catchError, map, shareReplay } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { ReportesFrApiService } from "../../reportes/shared/reportes-fr-api.service";

const URL_LINEA_NEGOCIO = environment.host + "/fr/lineaNegocio";
const URL_META = environment.host + "/fr/metaVentaProducto";

const txt = (v: unknown): string => String(v ?? "").trim();

/** Línea de negocio de Metas (Veterinaria 1, Veterinaria 2, Agrícola) con sus vendedores, rutas y clientes. */
export interface ILineaNegocioClientes {
  id: number;
  codigo: string;
  nombre: string;
  /** Vendedores del ERP de la línea (según sus metas de venta). */
  vendedores: string[];
  /** Rutas del módulo cuyo agente es un vendedor de la línea (RUTA_ASIGNADA_RT). */
  rutas: string[];
  /** Clientes asignados a esas rutas (RUTA_CLIENTE). */
  clientes: string[];
}

/**
 * La línea de negocio no está en el ERP: la define Metas (CINCOH.LineaNegocio) y cada vendedor queda en
 * una línea por sus metas (MetaVentaProducto.Vendedor + IdLineaNegocio). Los clientes de una línea son
 * los de las rutas cuyo agente es uno de esos vendedores. El agente de la ruta puede venir con el código
 * de AGENTE_ASOC_RT (p. ej. AG01) y se traduce a su vendedor (VBV).
 * Un vendedor sin metas (p. ej. VMQ, VOF) no queda en ninguna línea.
 */
@Injectable({ providedIn: "root" })
export class LineasNegocioClientesService {
  private _lineas$?: Observable<ILineaNegocioClientes[]>;

  constructor(private _reportes: ReportesFrApiService) {}

  getLineas(): Observable<ILineaNegocioClientes[]> {
    if (!this._lineas$) {
      this._lineas$ = forkJoin({
        lineas: this._reportes.getPaginado<{ id: number; codigo: string; nombre: string; activa?: boolean }>(URL_LINEA_NEGOCIO),
        metas: this._reportes.getPaginado<{ Vendedor: string; IdLineaNegocio: number; Anio: number; Mes: number }>(URL_META),
        rutas: this._reportes.getRutasAsignadas(),
        asignaciones: this._reportes.getRutaClientes(),
        agentes: this._reportes.getAgentes().pipe(catchError(() => of([]))),
      }).pipe(
        map(({ lineas, metas, rutas, asignaciones, agentes }) => {
          const vendedorDeAgente = new Map(agentes.map((a) => [a.codigo, a.vendedor]));
          // Línea de cada vendedor: la de su meta más reciente.
          const lineaDeVendedor = new Map<string, { linea: number; periodo: number }>();
          metas.forEach((m) => {
            const v = txt(m.Vendedor);
            const periodo = Number(m.Anio) * 100 + Number(m.Mes);
            const actual = lineaDeVendedor.get(v);
            if (!actual || periodo > actual.periodo) lineaDeVendedor.set(v, { linea: Number(m.IdLineaNegocio), periodo });
          });
          const clientesDeRuta = new Map<string, Set<string>>();
          asignaciones.forEach((a) => {
            const r = txt(a.RUTA);
            const s = clientesDeRuta.get(r) ?? new Set<string>();
            s.add(txt(a.CLIENTE));
            clientesDeRuta.set(r, s);
          });
          return lineas
            .filter((l) => l.activa !== false)
            .map((l) => {
              const vendedores = [...lineaDeVendedor.entries()].filter(([, x]) => x.linea === Number(l.id)).map(([v]) => v).sort();
              const rutasLinea = rutas
                .filter((r) => {
                  const ag = txt(r.AGENTE);
                  return vendedores.includes(vendedorDeAgente.get(ag) ?? ag) || vendedores.includes(ag);
                })
                .map((r) => txt(r.RUTA))
                .sort();
              const clientes = new Set<string>();
              rutasLinea.forEach((r) => clientesDeRuta.get(r)?.forEach((c) => clientes.add(c)));
              return {
                id: Number(l.id),
                codigo: txt(l.codigo),
                nombre: txt(l.nombre),
                vendedores,
                rutas: rutasLinea,
                clientes: [...clientes].sort(),
              };
            });
        }),
        shareReplay(1)
      );
    }
    return this._lineas$;
  }
}

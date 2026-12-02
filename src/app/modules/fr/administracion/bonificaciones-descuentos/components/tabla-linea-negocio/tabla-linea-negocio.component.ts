import { Component, Input, OnInit } from "@angular/core";
import { HttpErrorResponse } from "@angular/common/http";
import { MatDialog } from "@angular/material/dialog";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { EMPTY, forkJoin, from, Observable, of } from "rxjs";
import { catchError, expand, finalize, map, mergeMap, reduce, toArray } from "rxjs/operators";
import { IResponsePaginada } from "@app/shared/api-models-base-interface";
import {
  ILineaNegocioClientes,
  LineasNegocioClientesService,
} from "../../../condiciones-comerciales-shared/lineas-negocio-clientes.service";
import { BonDescApiService } from "../../bon-desc-api.service";
import { EstadoVigencia, IConfigBD, IFilaBD, llaveDe, vigenciaDe } from "../../bon-desc.model";
import { BonDescDialogComponent, IBonDescDialogData } from "../bon-desc-dialog/bon-desc-dialog.component";

const hoyIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const txt = (v: unknown): string => String(v ?? "").trim();
const CONCURRENCIA = 4;

/** Registros iguales (artículo + rango + valor) de los clientes de una línea, mostrados como uno. */
export interface IGrupoLinea {
  linea: ILineaNegocioClientes;
  muestra: IFilaBD;
  filas: IFilaBD[];
}

/**
 * Pestaña "por línea de negocio": lee la tabla por cliente (config.base), deja los registros de los
 * clientes de cada línea y los agrupa. Crear / editar / borrar actúa sobre todos los registros del grupo.
 */
@Component({
  selector: "app-tabla-linea-negocio",
  templateUrl: "./tabla-linea-negocio.component.html",
  styleUrls: ["../tabla-bon-desc/tabla-bon-desc.component.scss", "./tabla-linea-negocio.component.scss"],
})
export class TablaLineaNegocioComponent implements OnInit {
  @Input() config!: IConfigBD;

  readonly hoy = hoyIso();
  lineas: ILineaNegocioClientes[] = [];
  filtroLinea = "";
  filtroArticulo = "";
  soloVigentes = false;
  grupos: IGrupoLinea[] = [];
  cargando = false;
  borrando = "";
  private _todas: IFilaBD[] = [];

  constructor(
    private _api: BonDescApiService,
    private _lineasSrv: LineasNegocioClientesService,
    private _dialog: MatDialog,
    private _snotify: SnotifyService
  ) {}

  get base(): IConfigBD {
    return this.config.base!;
  }

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    const pagina = (p: number): Observable<IResponsePaginada<IFilaBD[]>> => this._api.listar(this.base, {}, p, 100);
    forkJoin({
      lineas: this._lineasSrv.getLineas(),
      filas: pagina(1).pipe(
        expand((r) => (r.success && r.pagination && r.pagination.page < r.pagination.totalPages ? pagina(r.pagination.page + 1) : EMPTY)),
        reduce((acc, r) => {
          if (!r.success) throw new Error((r.errors || []).join(", ") || "No se pudo consultar");
          return acc.concat(r.result || []);
        }, [] as IFilaBD[])
      ),
    })
      .pipe(finalize(() => (this.cargando = false)))
      .subscribe({
        next: ({ lineas, filas }) => {
          this.lineas = lineas;
          this._todas = filas;
          this.agrupar();
        },
        error: (e: unknown) => this._error(e instanceof Error && !(e instanceof HttpErrorResponse) ? e.message : this._mensaje(e)),
      });
  }

  /** Clave de "mismo registro" sin el cliente: artículo + rango + valores. */
  private _clave(f: IFilaBD): string {
    return [
      txt(f.ARTICULO),
      Number(f.CANT_MIN),
      Number(f.CANT_MAX),
      String(f.FECHA_INICIO).slice(0, 10),
      String(f.FECHA_FIN).slice(0, 10),
      ...this.base.valores.map((c) => txt(f[c.columna])),
    ].join("|");
  }

  agrupar(): void {
    const art = this.filtroArticulo.trim().toUpperCase();
    const grupos: IGrupoLinea[] = [];
    // Se agrupa en TODAS las líneas y luego se decide a cuál pertenece cada registro (ver abajo).
    this.lineas.forEach((linea) => {
        const clientes = new Set(linea.clientes);
        const porClave = new Map<string, IFilaBD[]>();
        this._todas
          .filter((f) => clientes.has(txt(f.CLIENTE)))
          .filter((f) => !art || txt(f.ARTICULO).toUpperCase().includes(art) || txt(f.DESCRIPCION_ARTICULO).toUpperCase().includes(art))
          .filter((f) => !this.soloVigentes || vigenciaDe(f, this.hoy) === "VIGENTE")
          .forEach((f) => {
            const k = this._clave(f);
            porClave.set(k, [...(porClave.get(k) ?? []), f]);
          });
        porClave.forEach((filas) => {
          // Solo se muestran como "de la línea" los que tiene más de un cliente o todos los de la línea;
          // un descuento suelto de un cliente sigue viéndose en la pestaña por cliente.
          if (filas.length > 1 || filas.length === linea.clientes.length) grupos.push({ linea, muestra: filas[0], filas });
        });
      });
    // Un cliente puede estar en rutas de varias líneas, así que un descuento creado para Veterinaria 1
    // también "toca" clientes de Agrícola y Veterinaria 2. La tabla no guarda la línea, así que el
    // registro se muestra en la línea que más cubre (la de mayor % de sus clientes) y en cualquier otra
    // que también lo tenga casi completo (>= 90 %, p. ej. si se creó para las dos).
    const cobertura = (g: IGrupoLinea) => g.filas.length / Math.max(g.linea.clientes.length, 1);
    const mejor = new Map<string, number>();
    grupos.forEach((g) => {
      const k = this._clave(g.muestra);
      mejor.set(k, Math.max(mejor.get(k) ?? 0, cobertura(g)));
    });
    const visibles = grupos
      .filter((g) => {
        const c = cobertura(g);
        return c >= (mejor.get(this._clave(g.muestra)) ?? 0) - 1e-9 || c >= 0.9;
      })
      .filter((g) => !this.filtroLinea || g.linea.codigo === this.filtroLinea);
    this.grupos = visibles.sort(
      (a, b) => a.linea.nombre.localeCompare(b.linea.nombre) || txt(a.muestra.ARTICULO).localeCompare(txt(b.muestra.ARTICULO))
    );
  }

  limpiar(): void {
    this.filtroLinea = "";
    this.filtroArticulo = "";
    this.soloVigentes = false;
    this.agrupar();
  }

  abrir(grupo: IGrupoLinea | null = null): void {
    this._dialog
      .open<BonDescDialogComponent, IBonDescDialogData, boolean>(BonDescDialogComponent, {
        width: "820px",
        maxWidth: "96vw",
        data: { config: this.config, fila: grupo ? grupo.muestra : null, grupo: grupo?.filas, lineaGrupo: grupo?.linea.nombre },
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (!guardado) return;
        this._snotify.success(grupo ? "Cambios guardados" : `Se creó el ${this.config.singular}`, { position: SnotifyPosition.rightTop });
        this.cargar();
      });
  }

  eliminar(grupo: IGrupoLinea): void {
    const f = grupo.muestra;
    this._snotify.confirm(
      `¿Eliminar este ${this.config.singular} (${grupo.linea.nombre}, ${txt(f.ARTICULO)}) de los ${grupo.filas.length} clientes?`,
      {
        position: SnotifyPosition.rightTop,
        timeout: 0,
        buttons: [
          {
            text: "SI, ELIMINAR",
            bold: true,
            action: (toast) => {
              this._snotify.remove(toast.id);
              this._borrarGrupo(grupo);
            },
          },
          { text: "CANCELAR" },
        ],
      }
    );
  }

  private _borrarGrupo(grupo: IGrupoLinea): void {
    this.borrando = this._clave(grupo.muestra) + grupo.linea.codigo;
    from(grupo.filas)
      .pipe(
        mergeMap(
          (f) =>
            this._api.eliminar(this.base, llaveDe(this.base, f)).pipe(
              map((r) => r.success),
              catchError(() => of(false))
            ),
          CONCURRENCIA
        ),
        toArray(),
        finalize(() => (this.borrando = ""))
      )
      .subscribe((ok) => {
        const fallos = ok.filter((x) => !x).length;
        if (fallos) this._error(`No se pudieron eliminar ${fallos} de ${ok.length} registros`);
        else this._snotify.info(`Eliminado de ${ok.length} clientes`, { position: SnotifyPosition.rightTop });
        this.cargar();
      });
  }

  // ------------------------------------------------------------------ presentación

  vigencia(fila: IFilaBD): EstadoVigencia {
    return vigenciaDe(fila, this.hoy);
  }

  textoVigencia(e: EstadoVigencia): string {
    return e === "VIGENTE" ? "Vigente" : e === "PROGRAMADA" ? "Programada" : "Vencida";
  }

  textoCantidades(fila: IFilaBD): string {
    const max = Number(fila.CANT_MAX);
    return max >= 999999 ? `${fila.CANT_MIN} o más` : `${fila.CANT_MIN} a ${max}`;
  }

  textoValor(fila: IFilaBD): string {
    if (this.config.esBonificacion) {
      const factor = fila.FACTOR_BONIF ? ` (factor ${Number(fila.FACTOR_BONIF)})` : "";
      return `Regala ${Number(fila.UNIDADES_BONIF)} × ${txt(fila.ARTICULO_BONIF)}${factor}`;
    }
    return fila.TIPO === "F" ? `$${Number(fila.MONTO).toFixed(2)} fijo` : `${Number(fila.MONTO)} %`;
  }

  esBorrando(g: IGrupoLinea): boolean {
    return this.borrando === this._clave(g.muestra) + g.linea.codigo;
  }

  private _mensaje(e: unknown): string {
    if (e instanceof HttpErrorResponse) {
      const errs = (e.error as { errors?: string[] } | null)?.errors;
      return errs?.length ? errs.join(", ") : e.message;
    }
    return "Ocurrió un error";
  }

  private _error(m: string): void {
    this._snotify.error(m, { position: SnotifyPosition.rightTop, timeout: 8000 });
  }
}

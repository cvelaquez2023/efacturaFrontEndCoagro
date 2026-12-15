import { Component, Inject, OnInit } from "@angular/core";
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, Validators } from "@angular/forms";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { HttpErrorResponse } from "@angular/common/http";
import { catchError, finalize, map, mergeMap, toArray } from "rxjs/operators";
import { from, Observable, of } from "rxjs";
import { IResponse } from "@app/shared/api-models-base-interface";
import { ArticulosClasificacionService, IArticuloClasif } from "../../articulos-clasificacion.service";
import { ICodigoNombre } from "../../../condiciones-comerciales-shared/condiciones-comerciales.model";
import { forkJoin } from "rxjs";
import { ClienteAsocRtApiService } from "../../../clientes/service/cliente-asoc-rt-api.service";
import { ReportesFrApiService } from "../../../../reportes/shared/reportes-fr-api.service";
import { IOpcionBuscable } from "@app/modules/metas/metas-shared/select-buscable/select-buscable.component";
import { BonDescApiService } from "../../bon-desc-api.service";
import { ICampoBD, IConfigBD, IFilaBD, llaveDe, MONEDAS, NIVELES_PRECIO } from "../../bon-desc.model";
import {
  ILineaNegocioClientes,
  LineasNegocioClientesService,
} from "../../../condiciones-comerciales-shared/lineas-negocio-clientes.service";

/** A qué artículos aplica un registro nuevo: uno solo, los de una familia / línea, o varios elegidos
 *  (por texto en el nombre, p. ej. CREDELIO, y/o agregados uno por uno). */
export type AplicarA = "articulo" | "familia" | "linea" | "productos";

/** Resultado de crear un registro por cada artículo de la familia / línea. */
export interface IResumenGrupo {
  creados: number;
  fallidos: { articulo: string; descripcion: string; error: string }[];
  /** "creado(s)" o "actualizado(s)". */
  accion?: string;
}

/** Tope de registros por guardado (clientes de la línea × artículos). */
const MAX_REGISTROS = 5000;

/** Peticiones simultáneas al crear por familia / línea. */
const CONCURRENCIA = 4;

export interface IBonDescDialogData {
  config: IConfigBD;
  /** null = nuevo. */
  fila: IFilaBD | null;
  /** Pestaña por línea de negocio: todos los registros (uno por cliente) del grupo que se edita. */
  grupo?: IFilaBD[];
  lineaGrupo?: string;
}

const hoyIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Validaciones del rango y del descuento (iguales a las del backend). */
const validarFormulario = (g: AbstractControl): ValidationErrors | null => {
  const v = g.value as Record<string, unknown>;
  const errores: ValidationErrors = {};
  if (v["cantMin"] !== null && v["cantMax"] !== null && Number(v["cantMin"]) > Number(v["cantMax"])) errores["cantidades"] = true;
  if (v["fechaInicio"] && v["fechaFin"] && String(v["fechaInicio"]) > String(v["fechaFin"])) errores["fechas"] = true;
  if (v["tipo"] === "P" && Number(v["monto"]) > 100) errores["porcentaje"] = true;
  return Object.keys(errores).length ? errores : null;
};

/** Crear / editar un descuento o una bonificación (la entidad solo se elige al crear). */
@Component({
  selector: "app-bon-desc-dialog",
  templateUrl: "./bon-desc-dialog.component.html",
  styleUrls: ["./bon-desc-dialog.component.scss"],
})
export class BonDescDialogComponent implements OnInit {
  readonly cfg: IConfigBD;
  readonly niveles = NIVELES_PRECIO;
  readonly monedas = MONEDAS;
  readonly esEdicion: boolean;
  form: FormGroup;
  guardando = false;
  errores: string[] = [];
  /** Texto a mostrar en los buscadores (cliente/artículo) al editar. */
  textos: Record<string, string> = {};
  /**
   * Clientes ASIGNADOS a una ruta (RUTA_CLIENTE): son exactamente los de erpadmin.cliente que baja la
   * handheld y contra los que valida el backend (~174 de ~5,700 del ERP). Un cliente registrado en FR
   * pero sin ruta asignada (CLIENTE_RT) no está en la handheld y el backend lo rechaza.
   */
  clientesRuta: IOpcionBuscable[] = [];
  cargandoClientes = false;

  /** Crear por familia / línea (solo al crear y si la tabla lleva artículo). */
  aplicarA: AplicarA = "articulo";
  grupoFamilia = "";
  grupoLinea = "";
  familias: ICodigoNombre[] = [];
  lineas: ICodigoNombre[] = [];
  /** Productos marcados (los que se guardan): candidatos menos los desmarcados. */
  articulosGrupo: IArticuloClasif[] = [];
  /** Productos de la familia / línea / texto (y los agregados a mano), con su casilla. */
  candidatos: IArticuloClasif[] = [];
  desmarcados = new Set<string>();
  /** "Varios productos": texto que debe contener el nombre (p. ej. CREDELIO). */
  textoNombre = "";
  private _agregados: IArticuloClasif[] = [];
  cargandoArticulos = false;
  progreso = { hechos: 0, total: 0 };
  resumen: IResumenGrupo | null = null;
  private _articulos: IArticuloClasif[] = [];

  /** Pestaña "por línea de negocio": las altas / cambios van a la tabla por cliente (cfg.base). */
  lineasNegocio: ILineaNegocioClientes[] = [];
  cargandoLineas = false;

  constructor(
    fb: FormBuilder,
    private _clasificacion: ArticulosClasificacionService,
    private _api: BonDescApiService,
    private _clientesRt: ClienteAsocRtApiService,
    private _reportes: ReportesFrApiService,
    private _lineasSrv: LineasNegocioClientesService,
    private _ref: MatDialogRef<BonDescDialogComponent, boolean>,
    @Inject(MAT_DIALOG_DATA) public data: IBonDescDialogData
  ) {
    this.cfg = data.config;
    const f = data.fila;
    this.esEdicion = !!f;
    const anio = new Date().getFullYear();
    const controles: Record<string, unknown[]> = {
      cantMin: [f ? Number(f.CANT_MIN) : 1, [Validators.required, Validators.min(0)]],
      cantMax: [f ? Number(f.CANT_MAX) : 999999, [Validators.required, Validators.min(0)]],
      fechaInicio: [f ? String(f.FECHA_INICIO).slice(0, 10) : hoyIso(), Validators.required],
      fechaFin: [f ? String(f.FECHA_FIN).slice(0, 10) : `${anio}-12-31`, Validators.required],
    };
    [...this.cfg.entidad, ...this.cfg.valores].forEach((c) => {
      const actual = f ? f[c.columna] : null;
      let inicial: unknown = actual ?? null;
      if (!f && c.tipo === "moneda") inicial = "D";
      if (!f && c.tipo === "tipoDescuento") inicial = "P";
      if (f && c.tipo === "lineaNegocio") inicial = data.lineaGrupo ?? null;
      const validadores = [];
      if (c.obligatorio) validadores.push(Validators.required);
      if (c.tipo === "numero" || c.tipo === "porcentaje") validadores.push(Validators.min(0));
      if (c.tipo === "porcentaje") validadores.push(Validators.max(100));
      controles[c.clave] = [{ value: inicial === null ? null : typeof inicial === "string" ? inicial.trim() : inicial, disabled: !!f && this.cfg.entidad.includes(c) }, validadores];
      if (f && (c.tipo === "cliente" || c.tipo === "articulo")) {
        const nombre =
          c.columna === "CLIENTE" ? f.NOMBRE_CLIENTE : c.columna === "ARTICULO" ? f.DESCRIPCION_ARTICULO : f.DESCRIPCION_ARTICULO_BONIF;
        this.textos[c.clave] = nombre ? `${String(actual).trim()} - ${nombre}` : String(actual ?? "").trim();
      }
    });
    this.form = fb.group(controles, { validators: validarFormulario });
  }

  ngOnInit(): void {
    if (this.cfg.porLineaNegocio && !this.esEdicion) {
      this.cargandoLineas = true;
      this._lineasSrv.getLineas().subscribe({
        next: (l) => {
          this.lineasNegocio = l;
          this.cargandoLineas = false;
        },
        error: () => (this.cargandoLineas = false),
      });
    }
    if (!this.esEdicion && this.tieneArticulo) {
      this.cargandoArticulos = true;
      this._clasificacion.getArticulos().subscribe((arts) => {
        this._articulos = arts;
        this.cargandoArticulos = false;
        this.actualizarGrupo();
      });
      this._clasificacion.getFamilias().subscribe((f) => (this.familias = f));
      this._clasificacion.getLineas().subscribe((l) => (this.lineas = l));
    }
    if (this.esEdicion || !this.cfg.entidad.some((c) => c.tipo === "cliente")) return;
    this.cargandoClientes = true;
    forkJoin({ clientes: this._clientesRt.getClientesConNombre(), asignados: this._reportes.getRutaClientes() }).subscribe({
      next: ({ clientes, asignados }) => {
        this.cargandoClientes = false;
        const enRuta = new Set(asignados.map((a) => String(a.CLIENTE).trim()));
        const nombre = new Map((clientes.result || []).map((c) => [String(c.CODIGO).trim(), String(c.NOMBRE ?? "").trim()]));
        this.clientesRuta = [...enRuta]
          .filter(Boolean)
          .map((codigo) => ({ codigo, nombre: nombre.get(codigo) ?? "" }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre))
          .map((c) => ({ valor: c.codigo, texto: c.nombre ? `${c.codigo} · ${c.nombre}` : c.codigo }));
      },
      error: () => (this.cargandoClientes = false),
    });
  }

  get tieneArticulo(): boolean {
    return this.cfg.entidad.some((c) => c.clave === "articulo");
  }

  /** Tabla real a la que se escribe (en "por línea de negocio", la tabla por cliente). */
  get cfgApi(): IConfigBD {
    return this.cfg.base ?? this.cfg;
  }

  get lineaElegida(): ILineaNegocioClientes | undefined {
    const codigo = this.form.get("lineaNegocio")?.value;
    return this.lineasNegocio.find((l) => l.codigo === codigo);
  }

  /** Registros que se crearán: clientes de la línea × artículos. */
  get totalRegistros(): number {
    const arts = this.porGrupo ? this.articulosGrupo.length : 1;
    return this.cfg.porLineaNegocio ? (this.lineaElegida?.clientes.length ?? 0) * arts : this.porGrupo ? arts : 1;
  }

  get porGrupo(): boolean {
    return !this.esEdicion && this.aplicarA !== "articulo";
  }

  /** Al cambiar a familia/línea el artículo deja de ser obligatorio (se crea uno por artículo). */
  cambiarAplicarA(): void {
    const control = this.form.get("articulo");
    if (control) {
      control.setValidators(this.porGrupo ? null : Validators.required);
      if (this.porGrupo) control.setValue(null);
      control.updateValueAndValidity();
    }
    this.resumen = null;
    this.desmarcados.clear();
    this.actualizarGrupo();
  }

  /** Candidatos según la familia / línea, o el texto del nombre + los agregados; y los marcados. */
  actualizarGrupo(): void {
    if (!this.porGrupo) {
      this.candidatos = [];
    } else if (this.aplicarA === "productos") {
      const q = this.textoNombre.trim().toUpperCase();
      const porTexto = q.length >= 3 ? this._articulos.filter((a) => a.descripcion.toUpperCase().includes(q)) : [];
      const vistos = new Set<string>();
      this.candidatos = [...porTexto, ...this._agregados]
        .filter((a) => !vistos.has(a.codigo) && !!vistos.add(a.codigo))
        .sort((a, b) => a.descripcion.localeCompare(b.descripcion));
    } else if (!this.grupoFamilia && !this.grupoLinea) {
      this.candidatos = [];
    } else {
      this.candidatos = this._articulos.filter(
        (a) => (!this.grupoFamilia || a.familia === this.grupoFamilia) && (!this.grupoLinea || a.linea === this.grupoLinea)
      );
    }
    this.articulosGrupo = this.candidatos.filter((a) => !this.desmarcados.has(a.codigo));
  }

  /** Familia / línea nueva: vuelven a quedar todos marcados. */
  cambiarGrupo(): void {
    this.desmarcados.clear();
    this.actualizarGrupo();
  }

  /** "Varios productos": agrega uno desde el buscador (queda marcado). */
  agregarProducto(item: ICodigoNombre | null): void {
    if (!item) return;
    const codigo = String(item.codigo).trim();
    const art = this._articulos.find((a) => a.codigo === codigo) ?? { codigo, descripcion: item.nombre, familia: "", linea: "" };
    if (!this._agregados.some((a) => a.codigo === codigo)) this._agregados.push(art);
    this.desmarcados.delete(codigo);
    this.actualizarGrupo();
  }

  marcar(a: IArticuloClasif, marcado: boolean): void {
    if (marcado) this.desmarcados.delete(a.codigo);
    else this.desmarcados.add(a.codigo);
    this.actualizarGrupo();
  }

  marcarTodos(marcado: boolean): void {
    this.desmarcados = marcado ? new Set() : new Set(this.candidatos.map((a) => a.codigo));
    this.actualizarGrupo();
  }

  get campos(): ICampoBD[] {
    return [...this.cfg.entidad, ...this.cfg.valores];
  }

  esEntidad(c: ICampoBD): boolean {
    return this.cfg.entidad.includes(c);
  }

  /** El monto es porcentaje (tipo P) o monto fijo (F). */
  get etiquetaMonto(): string {
    return this.form.get("tipo")?.value === "F" ? "Monto fijo ($)" : "Porcentaje (%)";
  }

  elegir(c: ICampoBD, item: ICodigoNombre | null): void {
    const control = this.form.get(c.clave);
    control?.setValue(item ? item.codigo : null);
    control?.markAsTouched();
  }

  /** Al elegir el nivel se pone su moneda (todos los niveles de NIVEL_LISTA son en dólares). */
  elegirNivel(nivel: string): void {
    const n = this.niveles.find((x) => x.nivel === nivel);
    if (n) this.form.get("moneda")?.setValue(n.moneda);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue() as Record<string, unknown>;
    const body: Record<string, unknown> = {
      cantMin: Number(v["cantMin"]),
      cantMax: Number(v["cantMax"]),
      fechaInicio: v["fechaInicio"],
      fechaFin: v["fechaFin"],
    };
    this.cfg.valores.forEach((c) => {
      const valor = v[c.clave];
      if (valor === null || valor === undefined || valor === "") {
        if (this.esEdicion && !c.obligatorio) body[c.clave] = null;
        return;
      }
      body[c.clave] = c.tipo === "numero" || c.tipo === "porcentaje" ? Number(valor) : String(valor).trim();
    });
    if (!this.esEdicion) this.cfg.entidad.forEach((c) => (body[c.clave] = String(v[c.clave] ?? "").trim()));

    if (this.cfg.porLineaNegocio) {
      delete body["lineaNegocio"];
      if (this.esEdicion) {
        const filas = this.data.grupo ?? (this.data.fila ? [this.data.fila] : []);
        this._ejecutar(
          filas.map((fila) => ({
            articulo: String(fila.CLIENTE ?? "").trim(),
            descripcion: String(fila.NOMBRE_CLIENTE ?? "").trim(),
            peticion: this._api.actualizar(this.cfgApi, llaveDe(this.cfgApi, fila), body),
          })),
          "actualizado(s)"
        );
        return;
      }
      const linea = this.lineaElegida;
      if (!linea) {
        this.errores = ["Elija la línea de negocio."];
        return;
      }
      const articulos = this.porGrupo
        ? this.articulosGrupo.map((a) => ({ codigo: a.codigo, descripcion: a.descripcion }))
        : [{ codigo: String(body["articulo"] ?? ""), descripcion: "" }];
      if (!linea.clientes.length || !articulos.length || !articulos[0].codigo) {
        this.errores = [!linea.clientes.length ? "La línea no tiene clientes en rutas." : this.porGrupo ? "Marque al menos un producto." : "Elija el artículo."];
        return;
      }
      if (linea.clientes.length * articulos.length > MAX_REGISTROS) {
        this.errores = [
          `Serían ${linea.clientes.length * articulos.length} registros (${linea.clientes.length} clientes × ${articulos.length} artículos). Elija un artículo o un grupo más pequeño (máx. ${MAX_REGISTROS}).`,
        ];
        return;
      }
      const tareas = articulos.flatMap((a) =>
        linea.clientes.map((cliente) => ({
          articulo: `${cliente} · ${a.codigo}`,
          descripcion: a.descripcion,
          peticion: this._api.crear(this.cfgApi, { ...body, cliente, articulo: a.codigo }),
        }))
      );
      this._ejecutar(tareas, "creado(s)");
      return;
    }

    if (this.porGrupo) {
      this._guardarPorGrupo(body);
      return;
    }

    this.guardando = true;
    this.errores = [];
    const peticion = this.esEdicion
      ? this._api.actualizar(this.cfg, llaveDe(this.cfg, this.data.fila!), body)
      : this._api.crear(this.cfg, body);
    peticion.pipe(finalize(() => (this.guardando = false))).subscribe({
      next: (r) => {
        if (!r.success) {
          this.errores = r.errors?.length ? r.errors : ["No se pudo guardar"];
          return;
        }
        this._ref.close(true);
      },
      error: (e: unknown) => {
        const errs = e instanceof HttpErrorResponse ? (e.error as { errors?: string[] } | null)?.errors : null;
        this.errores = errs?.length ? errs : ["No se pudo conectar con el servidor"];
      },
    });
  }

  /** Un registro por cada artículo de la familia / línea. Los que el backend rechaza (artículo que no
   *  tiene la handheld, rango que se cruza con otro…) se listan al final; los demás quedan creados. */
  private _guardarPorGrupo(body: Record<string, unknown>): void {
    const articulos = this.articulosGrupo;
    if (!articulos.length) {
      this.errores = [
        this.candidatos.length
          ? "Marque al menos un producto."
          : this.aplicarA === "productos"
          ? "Escriba parte del nombre o agregue productos."
          : this.grupoFamilia || this.grupoLinea
          ? "La familia / línea elegida no tiene artículos."
          : "Elija una familia o una línea.",
      ];
      return;
    }
    this.guardando = true;
    this.errores = [];
    this.resumen = null;
    this.progreso = { hechos: 0, total: articulos.length };
    const textoError = (e: unknown): string => {
      const errs = e instanceof HttpErrorResponse ? (e.error as { errors?: string[] } | null)?.errors : null;
      return errs?.length ? errs.join(", ") : "No se pudo conectar con el servidor";
    };
    from(articulos)
      .pipe(
        mergeMap(
          (a) =>
            this._api.crear(this.cfg, { ...body, articulo: a.codigo }).pipe(
              map((r) => ({ a, error: r.success ? "" : (r.errors || []).join(", ") || "No se pudo guardar" })),
              catchError((e) => of({ a, error: textoError(e) })),
              finalize(() => this.progreso.hechos++)
            ),
          CONCURRENCIA
        ),
        toArray(),
        finalize(() => (this.guardando = false))
      )
      .subscribe((resultados) => {
        const fallidos = resultados
          .filter((r) => r.error)
          .map((r) => ({ articulo: r.a.codigo, descripcion: r.a.descripcion, error: r.error }));
        this.resumen = { creados: resultados.length - fallidos.length, fallidos };
      });
  }

  /** Ejecuta muchas altas / cambios con concurrencia limitada y deja el resumen. */
  private _ejecutar(
    tareas: { articulo: string; descripcion: string; peticion: Observable<IResponse<unknown>> }[],
    accion: string
  ): void {
    if (!tareas.length) {
      this.errores = ["No hay registros que guardar."];
      return;
    }
    this.guardando = true;
    this.errores = [];
    this.resumen = null;
    this.progreso = { hechos: 0, total: tareas.length };
    const textoError = (e: unknown): string => {
      const errs = e instanceof HttpErrorResponse ? (e.error as { errors?: string[] } | null)?.errors : null;
      return errs?.length ? errs.join(", ") : "No se pudo conectar con el servidor";
    };
    from(tareas)
      .pipe(
        mergeMap(
          (t) =>
            t.peticion.pipe(
              map((r) => ({ t, error: r.success ? "" : (r.errors || []).join(", ") || "No se pudo guardar" })),
              catchError((e) => of({ t, error: textoError(e) })),
              finalize(() => this.progreso.hechos++)
            ),
          CONCURRENCIA
        ),
        toArray(),
        finalize(() => (this.guardando = false))
      )
      .subscribe((resultados) => {
        const fallidos = resultados
          .filter((r) => r.error)
          .map((r) => ({ articulo: r.t.articulo, descripcion: r.t.descripcion, error: r.error }));
        this.resumen = { creados: resultados.length - fallidos.length, fallidos, accion };
      });
  }

  cerrarResumen(): void {
    this._ref.close((this.resumen?.creados ?? 0) > 0);
  }
}

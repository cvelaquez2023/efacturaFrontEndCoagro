import { Component, OnInit, ViewChild } from "@angular/core";
import { MatDialog } from "@angular/material/dialog";
import { ImportarCondicionesComponent } from "../importar-condiciones/importar-condiciones.component";
import { BuscadorErpComponent } from "../../../condiciones-comerciales-shared/buscador-erp/buscador-erp.component";
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, Validators } from "@angular/forms";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { concat, from, Observable, of } from "rxjs";
import { catchError, debounceTime, finalize, map, mergeMap, toArray } from "rxjs/operators";
import { IResponse } from "@app/shared/api-models-base-interface";
import { hoyIso } from "../../../../reportes/shared/reporte-utils";
import {
  CatalogosComercialesService,
  mensajeErrorComercial,
} from "../../../condiciones-comerciales-shared/catalogos-comerciales.service";
import {
  ALCANCES,
  Alcance,
  describirCondicion,
  ESTADOS,
  EstadoRegla,
  IArticuloBusqueda,
  ICodigoNombre,
  ICondicionCliente,
  ICondicionClienteBody,
  NOMBRE_ESTADO,
} from "../../../condiciones-comerciales-shared/condiciones-comerciales.model";
import { CondicionClienteApiService } from "../../service/condicion-cliente-api.service";

interface IGrupoCliente {
  cliente: string;
  nombre: string;
  agente: string;
  enCartera: boolean;
  rutas: string;
  condiciones: ICondicionCliente[];
}

/** Producto de la línea / texto elegido, con su casilla. */
interface IArticuloSel {
  codigo: string;
  nombre: string;
  sel: boolean;
}

/** Descuento máximo O precio especial: uno y solo uno. */
const unoDeDos = (grupo: AbstractControl): ValidationErrors | null => {
  const vacio = (v: unknown) => v === null || v === undefined || v === "";
  const d = grupo.get("descuentoMax")?.value;
  const p = grupo.get("precioEspecial")?.value;
  return vacio(d) === vacio(p) ? { unoDeDos: true } : null;
};

const fechasEnOrden = (grupo: AbstractControl): ValidationErrors | null => {
  const ini = grupo.get("fechaInicio")?.value;
  const fin = grupo.get("fechaFin")?.value;
  return ini && fin && fin < ini ? { fechas: true } : null;
};

const CONCURRENCIA = 4;
const TAB_AGREGAR = 0;
const TAB_CREADAS = 1;

/**
 * Condiciones Especiales por Cliente: aquí se autorizan los descuentos máximos o precios
 * especiales de cada cliente, por producto, línea o texto, con fecha de inicio y fin.
 *
 * Pestaña "Agregar": al elegir una línea o un texto se listan sus productos, todos marcados.
 * Si se dejan todos, se guarda UNA condición por línea/texto; si se desmarcan algunos, se guarda
 * una condición por artículo para cada producto marcado (el backend solo entiende A, L o T).
 * El precio especial sin IVA solo va con artículo.
 */
@Component({
  selector: "app-condiciones-cliente-page",
  templateUrl: "./condiciones-cliente-page.component.html",
  styleUrls: [
    "../../../condiciones-comerciales-shared/_comercial.scss",
    "./condiciones-cliente-page.component.scss",
  ],
})
export class CondicionesClientePageComponent implements OnInit {
  constructor(
    private _fb: FormBuilder,
    private _snotify: SnotifyService,
    private _api: CondicionClienteApiService,
    private _catalogos: CatalogosComercialesService,
    private _dialog: MatDialog
  ) {}

  readonly modoPrueba = !CondicionClienteApiService.BACKEND_DISPONIBLE;
  readonly alcances = ALCANCES;
  readonly estados = ESTADOS;
  readonly nombreEstado = NOMBRE_ESTADO;
  readonly describir = describirCondicion;

  tab = TAB_AGREGAR;
  form!: FormGroup;
  lineas: ICodigoNombre[] = [];
  /** Condición que se está editando (null = nueva). */
  editando: ICondicionCliente | null = null;
  guardando = false;
  progreso = { hechos: 0, total: 0 };
  cargando = false;
  verAyuda = false;
  borrando = new Set<number>();
  @ViewChild("buscadorCliente") buscadorCliente?: BuscadorErpComponent;
  @ViewChild("buscadorArticulo") buscadorArticulo?: BuscadorErpComponent;

  /** Productos de la línea / texto elegido. */
  articulosAlcance: IArticuloSel[] = [];
  cargandoArticulos = false;
  filtroProductos = "";

  todas: ICondicionCliente[] = [];
  grupos: IGrupoCliente[] = [];
  agentes: string[] = [];
  filtroTexto = "";
  filtroAgente = "";
  filtroEstado: EstadoRegla | "" = "";

  get editandoId(): number | null {
    return this.editando?.ID ?? null;
  }

  ngOnInit(): void {
    this.form = this._fb.group(
      {
        cliente: ["", Validators.required],
        clienteNombre: [""],
        alcance: ["L" as Alcance, Validators.required],
        valor: ["", Validators.required],
        valorDescripcion: [""],
        descuentoMax: [null, [Validators.min(0.01), Validators.max(100)]],
        precioEspecial: [{ value: null, disabled: true }, [Validators.min(0.0001)]],
        cantidadMin: [null, [Validators.min(1), Validators.pattern(/^\d+$/)]],
        fechaInicio: [hoyIso(), Validators.required],
        fechaFin: [null],
        notas: ["", Validators.maxLength(250)],
        activa: [true],
      },
      { validators: [unoDeDos, fechasEnOrden] }
    );
    this.form.get("alcance")!.valueChanges.subscribe(() => {
      this.form.patchValue({ valor: "", valorDescripcion: "" }, { emitEvent: false });
      this.articulosAlcance = [];
      this.buscadorArticulo?.limpiar(false);
      this._ajustarPrecioEspecial();
    });
    // Línea elegida o texto escrito: se listan sus productos (todos marcados).
    this.form
      .get("valor")!
      .valueChanges.pipe(debounceTime(350))
      .subscribe(() => this._cargarArticulosAlcance());
    this._catalogos.getLineas().subscribe((l) => (this.lineas = l));
    this.cargar();
  }

  get alcance(): Alcance {
    return this.form.get("alcance")!.value;
  }

  /** El precio especial sin IVA es por producto exacto: con línea o texto se deshabilita. */
  private _ajustarPrecioEspecial(): void {
    const control = this.form.get("precioEspecial")!;
    if (this.alcance === "A") {
      control.enable({ emitEvent: false });
    } else {
      control.setValue(null, { emitEvent: false });
      control.disable({ emitEvent: false });
    }
    this.form.updateValueAndValidity({ emitEvent: false });
  }

  // ------------------------------------------------------------ productos de la línea / texto

  private _cargarArticulosAlcance(): void {
    const alcance = this.alcance;
    const valor = String(this.form.get("valor")!.value ?? "").trim().toUpperCase();
    if (alcance === "A" || !valor || (alcance === "T" && valor.length < 3)) {
      this.articulosAlcance = [];
      return;
    }
    this.cargandoArticulos = true;
    this._catalogos
      .todosLosArticulos()
      .pipe(finalize(() => (this.cargandoArticulos = false)))
      .subscribe({
        next: (arts) => {
          // Mismo criterio que el cálculo de precio del backend (utils/precioFr.js).
          this.articulosAlcance = arts
            .filter((a) =>
              alcance === "L"
                ? (a.CLASIFICACION_3 || "").toUpperCase() === valor
                : a.DESCRIPCION.toUpperCase().includes(valor)
            )
            .sort((a, b) => a.DESCRIPCION.localeCompare(b.DESCRIPCION))
            .map((a) => ({ codigo: a.ARTICULO, nombre: a.DESCRIPCION, sel: true }));
          this.filtroProductos = "";
        },
        error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudieron cargar los productos")),
      });
  }

  get productosVisibles(): IArticuloSel[] {
    const q = this.filtroProductos.trim().toUpperCase();
    return q
      ? this.articulosAlcance.filter((a) => a.codigo.toUpperCase().includes(q) || a.nombre.toUpperCase().includes(q))
      : this.articulosAlcance;
  }

  get seleccionados(): IArticuloSel[] {
    return this.articulosAlcance.filter((a) => a.sel);
  }

  get todosMarcados(): boolean {
    return this.articulosAlcance.length > 0 && this.seleccionados.length === this.articulosAlcance.length;
  }

  marcarTodos(valor: boolean): void {
    this.productosVisibles.forEach((a) => (a.sel = valor));
  }

  get nombreValor(): string {
    const v = String(this.form.get("valor")!.value ?? "").trim();
    return this.alcance === "L" ? this.lineas.find((l) => l.codigo === v)?.nombre || v : v.toUpperCase();
  }

  // ------------------------------------------------------------ lista

  cargar(): void {
    this.cargando = true;
    this._api.getCondiciones({ fecha: hoyIso() }).subscribe({
      next: (filas) => {
        this.todas = filas;
        this.agentes = Array.from(new Set(filas.map((f) => f.AGENTE_NOMBRE || "").filter(Boolean))).sort();
        this.aplicarFiltros();
        this.cargando = false;
      },
      error: (e: unknown) => {
        this.cargando = false;
        this._error(mensajeErrorComercial(e, "No se pudieron cargar las condiciones"));
      },
    });
  }

  aplicarFiltros(): void {
    const q = this.filtroTexto.trim().toUpperCase();
    const filtradas = this.todas
      .filter((c) => !this.filtroEstado || c.ESTADO === this.filtroEstado)
      .filter((c) => !this.filtroAgente || c.AGENTE_NOMBRE === this.filtroAgente)
      .filter(
        (c) =>
          !q ||
          c.CLIENTE.toUpperCase().includes(q) ||
          c.CLIENTE_NOMBRE.toUpperCase().includes(q) ||
          c.VALOR.toUpperCase().includes(q) ||
          c.VALOR_DESCRIPCION.toUpperCase().includes(q)
      );
    const porCliente = new Map<string, IGrupoCliente>();
    filtradas.forEach((c) => {
      const g = porCliente.get(c.CLIENTE) ?? {
        cliente: c.CLIENTE,
        nombre: c.CLIENTE_NOMBRE,
        agente: c.AGENTE_NOMBRE || "",
        enCartera: c.EN_CARTERA,
        rutas: c.RUTAS,
        condiciones: [],
      };
      g.condiciones.push(c);
      porCliente.set(c.CLIENTE, g);
    });
    this.grupos = Array.from(porCliente.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
    // Dentro del cliente: líneas, luego textos, luego artículos; y por nombre.
    const orden: Record<string, number> = { L: 0, T: 1, A: 2 };
    this.grupos.forEach((g) =>
      g.condiciones.sort(
        (a, b) =>
          orden[a.ALCANCE] - orden[b.ALCANCE] ||
          a.VALOR_DESCRIPCION.localeCompare(b.VALOR_DESCRIPCION) ||
          a.ID - b.ID
      )
    );
  }

  get totalFiltradas(): number {
    return this.grupos.reduce((t, g) => t + g.condiciones.length, 0);
  }

  // ------------------------------------------------------------ formulario

  elegirCliente(item: ICodigoNombre | null): void {
    this.form.patchValue({ cliente: item?.codigo ?? "", clienteNombre: item?.nombre ?? "" });
    this.form.get("cliente")!.markAsTouched();
  }

  elegirArticulo(item: IArticuloBusqueda | ICodigoNombre | null): void {
    this.form.patchValue({ valor: item?.codigo ?? "", valorDescripcion: item?.nombre ?? "" });
    this.form.get("valor")!.markAsTouched();
  }

  /** Al escribir en uno de los dos campos, se limpia el otro (son excluyentes). */
  exclusivo(campo: "descuentoMax" | "precioEspecial"): void {
    const otro = campo === "descuentoMax" ? "precioEspecial" : "descuentoMax";
    const valor = this.form.get(campo)!.value;
    if (valor !== null && valor !== "" && this.form.get(otro)!.enabled) this.form.get(otro)!.setValue(null);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const errores = this.form.errors ?? {};
      this._aviso(
        errores["unoDeDos"]
          ? this.alcance === "A"
            ? "Indique el descuento máximo o el precio especial (solo uno)"
            : "Indique el descuento máximo"
          : errores["fechas"]
          ? "La fecha fin no puede ser menor que la fecha de inicio"
          : "Revise los campos marcados en rojo"
      );
      return;
    }
    const f = this.form.getRawValue();
    const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
    const body: ICondicionClienteBody = {
      cliente: f.cliente,
      alcance: f.alcance,
      valor: String(f.valor).trim(),
      descuentoMax: num(f.descuentoMax),
      precioEspecial: f.alcance === "A" ? num(f.precioEspecial) : null,
      cantidadMin: num(f.cantidadMin),
      fechaInicio: f.fechaInicio,
      fechaFin: f.fechaFin || null,
      activa: f.activa ? "S" : "N",
      notas: f.notas?.trim() || null,
    };
    const extra = { clienteNombre: f.clienteNombre, valorDescripcion: f.valorDescripcion };

    if (body.alcance !== "A") {
      if (this.cargandoArticulos) return this._aviso("Espere a que carguen los productos");
      if (!this.articulosAlcance.length) return this._aviso("La línea o el texto no tiene productos");
      const marcados = this.seleccionados;
      if (!marcados.length) return this._aviso("Marque al menos un producto");
      if (marcados.length < this.articulosAlcance.length) {
        this._guardarPorArticulo(body, marcados);
        return;
      }
    }

    const llamada =
      this.editando != null
        ? this._api.updateCondicion(this.editando.ID, body, extra)
        : this._api.createCondicion(body, extra);
    this.guardando = true;
    llamada.pipe(finalize(() => (this.guardando = false))).subscribe({
      next: (r) => {
        if (!r.success) {
          this._error(r.errors?.join(". ") || "No se pudo guardar");
          return;
        }
        this._snotify.success(this.editando != null ? "Condición actualizada" : "Condición agregada", {
          position: SnotifyPosition.rightTop,
        });
        this._despuesDeGuardar();
      },
      error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo guardar la condición")),
    });
  }

  /**
   * Solo algunos productos de la línea / texto: una condición por artículo marcado. Si el cliente
   * ya tiene una condición activa de ese artículo, se actualiza en vez de duplicarla. Al editar una
   * condición de línea / texto, esta se quita y queda reemplazada por las de artículo.
   */
  private _guardarPorArticulo(base: ICondicionClienteBody, marcados: IArticuloSel[]): void {
    const existentes = new Map(
      this.todas
        .filter((c) => c.CLIENTE === base.cliente && c.ALCANCE === "A" && c.ACTIVA === "S")
        .map((c) => [c.VALOR, c])
    );
    const tareas = marcados.map((a) => {
      const body: ICondicionClienteBody = { ...base, alcance: "A", valor: a.codigo };
      const extra = { clienteNombre: this.form.get("clienteNombre")!.value, valorDescripcion: a.nombre };
      const previa = existentes.get(a.codigo);
      return {
        articulo: a,
        peticion: previa ? this._api.updateCondicion(previa.ID, body, extra) : this._api.createCondicion(body, extra),
      };
    });
    const quitarOriginal: Observable<IResponse<number> | null> = this.editando
      ? this._api.deleteCondicion(this.editando.ID)
      : of(null);

    this.guardando = true;
    this.progreso = { hechos: 0, total: tareas.length };
    concat(
      quitarOriginal.pipe(map(() => [] as string[])),
      from(tareas).pipe(
        mergeMap(
          (t) =>
            t.peticion.pipe(
              map((r) => (r.success ? "" : `${t.articulo.codigo}: ${(r.errors || []).join(", ") || "no se guardó"}`)),
              catchError((e: unknown) => of(`${t.articulo.codigo}: ${mensajeErrorComercial(e, "no se guardó")}`)),
              finalize(() => this.progreso.hechos++)
            ),
          CONCURRENCIA
        ),
        toArray()
      )
    )
      .pipe(
        toArray(),
        map((partes) => partes.flat().filter(Boolean)),
        finalize(() => (this.guardando = false))
      )
      .subscribe({
        next: (fallos) => {
          const ok = tareas.length - fallos.length;
          if (ok) {
            this._snotify.success(`Se guardaron ${ok} condición(es) por artículo (${this.nombreValor})`, {
              position: SnotifyPosition.rightTop,
            });
          }
          if (fallos.length) {
            this._snotify.error(`No se guardaron ${fallos.length}: ${fallos.slice(0, 5).join(" · ")}`, {
              position: SnotifyPosition.rightTop,
              timeout: 10000,
            });
          }
          this._despuesDeGuardar();
        },
        error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo guardar")),
      });
  }

  private _despuesDeGuardar(): void {
    const eraEdicion = this.editando != null;
    this.cancelar();
    this.cargar();
    if (eraEdicion) this.tab = TAB_CREADAS;
  }

  editar(c: ICondicionCliente): void {
    this.editando = c;
    this.tab = TAB_AGREGAR;
    this.form.patchValue(
      { cliente: c.CLIENTE, clienteNombre: c.CLIENTE_NOMBRE, alcance: c.ALCANCE },
      { emitEvent: false }
    );
    this._ajustarPrecioEspecial();
    this.form.patchValue({
      valor: c.VALOR,
      valorDescripcion: c.VALOR_DESCRIPCION,
      descuentoMax: c.DESCUENTO_MAX,
      precioEspecial: c.ALCANCE === "A" ? c.PRECIO_ESPECIAL : null,
      cantidadMin: c.CANTIDAD_MIN,
      fechaInicio: c.FECHA_INICIO,
      fechaFin: c.FECHA_FIN,
      notas: c.NOTAS ?? "",
      activa: c.ACTIVA === "S",
    });
    // Los buscadores están en la otra pestaña / aparecen con el alcance: se fijan en el siguiente ciclo.
    setTimeout(() => {
      this.buscadorCliente?.fijarTexto(`${c.CLIENTE} - ${c.CLIENTE_NOMBRE}`);
      this.buscadorArticulo?.fijarTexto(c.ALCANCE === "A" ? `${c.VALOR} - ${c.VALOR_DESCRIPCION}` : "");
    });
  }

  cancelar(): void {
    this.editando = null;
    this.form.reset(
      {
        cliente: "",
        clienteNombre: "",
        alcance: "L",
        valor: "",
        valorDescripcion: "",
        descuentoMax: null,
        precioEspecial: null,
        cantidadMin: null,
        fechaInicio: hoyIso(),
        fechaFin: null,
        notas: "",
        activa: true,
      },
      { emitEvent: false }
    );
    this._ajustarPrecioEspecial();
    this.articulosAlcance = [];
    this.filtroProductos = "";
    this.buscadorCliente?.limpiar(false);
    this.buscadorArticulo?.limpiar(false);
  }

  quitar(c: ICondicionCliente): void {
    this._confirmar(`¿Quitar "${describirCondicion(c)}" de ${c.CLIENTE_NOMBRE}?`, () => this._borrar([c]));
  }

  quitarCliente(g: IGrupoCliente): void {
    this._confirmar(
      `¿Quitar las ${g.condiciones.length} condición(es) mostradas de ${g.nombre}?`,
      () => this._borrar(g.condiciones)
    );
  }

  esBorrando(c: ICondicionCliente): boolean {
    return this.borrando.has(c.ID);
  }

  private _borrar(condiciones: ICondicionCliente[]): void {
    condiciones.forEach((c) => this.borrando.add(c.ID));
    from(condiciones)
      .pipe(
        mergeMap(
          (c) =>
            this._api.deleteCondicion(c.ID).pipe(
              map((r) => (r.success ? "" : (r.errors || []).join(", ") || "No se pudo quitar")),
              catchError((e: unknown) => of(mensajeErrorComercial(e, "No se pudo quitar")))
            ),
          CONCURRENCIA
        ),
        toArray(),
        finalize(() => condiciones.forEach((c) => this.borrando.delete(c.ID)))
      )
      .subscribe((resultados) => {
        const fallos = resultados.filter(Boolean);
        if (fallos.length) this._error(`No se pudieron quitar ${fallos.length}: ${fallos[0]}`);
        const ok = resultados.length - fallos.length;
        if (ok) this._snotify.info(ok === 1 ? "Condición quitada" : `${ok} condiciones quitadas`, { position: SnotifyPosition.rightTop });
        if (this.editando && condiciones.some((c) => c.ID === this.editando!.ID)) this.cancelar();
        this.cargar();
      });
  }

  alternarActiva(c: ICondicionCliente): void {
    const body = { ...CondicionClienteApiService.aCuerpo(c), activa: c.ACTIVA === "S" ? "N" : "S" } as ICondicionClienteBody;
    this._api
      .updateCondicion(c.ID, body, { clienteNombre: c.CLIENTE_NOMBRE, valorDescripcion: c.VALOR_DESCRIPCION })
      .subscribe({
        next: (r) => {
          if (!r.success) return this._error(r.errors?.join(". ") || "No se pudo actualizar");
          this.cargar();
        },
        error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo actualizar")),
      });
  }

  /** Carga masiva desde la plantilla condiciones_especiales_*.xlsx. */
  abrirImportar(): void {
    this._dialog
      .open(ImportarCondicionesComponent, { width: "1100px", maxWidth: "96vw", maxHeight: "94vh", disableClose: true })
      .afterClosed()
      .subscribe((hubo?: boolean) => {
        if (hubo) this.cargar();
      });
  }

  /** Confirmación que no se cierra sola (antes desaparecía antes de poder pulsar "SI"). */
  private _confirmar(texto: string, accion: () => void): void {
    this._snotify.confirm(texto, {
      position: SnotifyPosition.rightTop,
      timeout: 0,
      closeOnClick: false,
      buttons: [
        {
          text: "SI, QUITAR",
          bold: true,
          action: (toast) => {
            this._snotify.remove(toast.id);
            accion();
          },
        },
        { text: "CANCELAR", action: (toast) => this._snotify.remove(toast.id) },
      ],
    });
  }

  private _aviso(texto: string): void {
    this._snotify.warning(texto, { position: SnotifyPosition.rightTop });
  }

  private _error(texto: string): void {
    this._snotify.error(texto, { position: SnotifyPosition.rightTop });
  }
}

import { Component, Input, OnInit, ViewChild } from "@angular/core";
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
  describirAlcance,
  describirCondicion,
  ESTADOS,
  EstadoRegla,
  IArticuloBusqueda,
  ICodigoNombre,
  ICondicionCliente,
  ICondicionClienteBody,
  IPromocion,
  IPromocionBody,
  NOMBRE_ESTADO,
} from "../../../condiciones-comerciales-shared/condiciones-comerciales.model";
import { CondicionClienteApiService } from "../../service/condicion-cliente-api.service";
import { PromocionApiService } from "../../../promociones/service/promocion-api.service";
import { IOpcionBuscable } from "@app/modules/metas/metas-shared/select-buscable/select-buscable.component";

/** Marca de las promociones que se crean desde aquí como "condición por tipo de cliente". */
const MARCA_TIPO = "Condición especial por tipo de cliente";
/** Las promociones exigen fecha fin: "sin vencimiento" se guarda así. */
const SIN_VENCIMIENTO = "2099-12-31";
/**
 * Marca de las bonificaciones (promociones TIPO B) que se crean desde aquí para un cliente o un tipo de
 * cliente. Se guardan como promoción porque la handheld baja las promociones (/fr/sync/promociones…)
 * y no las condiciones.
 */
const MARCA_BONIF = "Bonificación especial (Condiciones por cliente)";

/** Fila de "Productos que hay que comprar". */
interface IFilaCompra {
  articulo: string | null;
  porCada: number | null;
}

/** Fila de "Productos que se regalan". */
interface IFilaRegalo {
  articulo: string | null;
  cantidad: number | null;
}

/** Regalo válido: lo da una promoción de bonificación vigente que incluye algún producto elegido. */
interface IRegaloValido {
  articulo: string;
  descripcion: string;
  /** Cantidad gratis y "por cada" de la promoción (sugeridos al elegirlo). */
  cantidad: number;
  porCada: number;
  promo: IPromocion;
}

/** Descuento máximo / precio especial (C) o bonificación compre y lleve (B). */
type Clase = "C" | "B";

interface IGrupoTipo {
  tipo: string;
  nombre: string;
  promos: IPromocion[];
}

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
  /** CLASIFICACION_3 (línea), para saber qué promociones de línea lo incluyen. */
  linea: string;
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
/** C un cliente, K tipo de cliente, T todos los clientes (solo bonificaciones). */
type Para = "C" | "K" | "T";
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
 *
 * "Para: Tipo de cliente": FR_CONDICION_CLIENTE no acepta tipos, así que se guarda como una promoción
 * (FR_PROMOCION, DESTINO K) con la descripción MARCA_TIPO; el backend la aplica en el precio
 * (CLIENTE_CIA.TIPO_CLI del cliente) y la envía a la app. No se listan productos.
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
  /** Dentro de la pestaña de Bonificaciones y Descuentos: sin título propio ni marco de página. */
  @Input() embebido = false;
  constructor(
    private _fb: FormBuilder,
    private _snotify: SnotifyService,
    private _api: CondicionClienteApiService,
    private _catalogos: CatalogosComercialesService,
    private _dialog: MatDialog,
    private _promos: PromocionApiService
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
  /** Condición por tipo de cliente (promoción) que se está editando. */
  editandoPromo: IPromocion | null = null;
  tiposCliente: ICodigoNombre[] = [];
  promosTipo: IPromocion[] = [];
  /** Promociones de bonificación activas y vigentes (o programadas): de ahí salen los regalos disponibles. */
  promosBonif: IPromocion[] = [];
  /** Bonificaciones especiales creadas desde aquí (MARCA_BONIF). */
  bonifEspeciales: IPromocion[] = [];

  /** Qué se agrega: condición de descuento / precio, o bonificación (compre y lleve). */
  clase: Clase = "C";
  /** Bonificación: línea de la que salen los productos que hay que comprar. */
  lineaBonif = "";
  compra: IFilaCompra[] = [{ articulo: null, porCada: null }];
  regalosFilas: IFilaRegalo[] = [{ articulo: null, cantidad: null }];
  /** Artículos de la línea elegida, para el selector con buscador. */
  opcionesLinea: IOpcionBuscable[] = [];
  private _artsLinea = new Map<string, IArticuloSel>();
  /** Regalos que dan las promociones de los productos elegidos (lo único que se puede regalar). */
  regalosValidos: IRegaloValido[] = [];
  opcionesRegalo: IOpcionBuscable[] = [];
  gruposTipo: IGrupoTipo[] = [];
  guardando = false;
  progreso = { hechos: 0, total: 0 };
  cargando = false;
  verAyuda = false;
  borrando = new Set<number>();
  @ViewChild("buscadorCliente") buscadorCliente?: BuscadorErpComponent;
  @ViewChild("buscadorArticulo") buscadorArticulo?: BuscadorErpComponent;

  /** Productos de la línea / texto elegido. */
  articulosAlcance: IArticuloSel[] = [];
  /** Al editar una condición por tipo con solo algunos productos: los que deben quedar marcados. */
  private _preseleccion: Set<string> | null = null;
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

  get enEdicion(): boolean {
    return this.editando != null || this.editandoPromo != null;
  }

  get textoEdicion(): string {
    return this.editando ? describirCondicion(this.editando) : this.editandoPromo ? this.describirPromo(this.editandoPromo) : "";
  }

  get para(): Para {
    return this.form.get("para")!.value;
  }

  ngOnInit(): void {
    this.form = this._fb.group(
      {
        para: ["C" as Para],
        tipoCliente: [""],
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
    this.form.get("para")!.valueChanges.subscribe(() => this._ajustarPara());
    this._catalogos.getLineas().subscribe((l) => (this.lineas = l));
    this._catalogos.getTiposCliente().subscribe((t) => {
      this.tiposCliente = t;
      this.aplicarFiltros();
    });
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

  /** Cliente o tipo de cliente: cambia qué campo es obligatorio. Con tipo no se listan productos. */
  private _ajustarPara(): void {
    const porTipo = this.para === "K";
    const todos = this.para === "T";
    const cliente = this.form.get("cliente")!;
    const tipo = this.form.get("tipoCliente")!;
    cliente.setValidators(porTipo || todos ? null : Validators.required);
    tipo.setValidators(porTipo ? Validators.required : null);
    cliente.updateValueAndValidity({ emitEvent: false });
    tipo.updateValueAndValidity({ emitEvent: false });
    this._cargarArticulosAlcance();
  }

  nombreTipo(codigo: string): string {
    return this.tiposCliente.find((t) => t.codigo === String(codigo).trim())?.nombre || String(codigo).trim();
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
            .map((a) => ({
              codigo: a.ARTICULO,
              nombre: a.DESCRIPCION,
              linea: a.CLASIFICACION_3 || "",
              sel: !this._preseleccion || this._preseleccion.has(a.ARTICULO),
            }));
          this._preseleccion = null;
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

  // ------------------------------------------------------------ regalos según las promociones

  // ------------------------------------------------------------ bonificación (compre y lleve)

  cambiarClase(clase: Clase): void {
    this.clase = clase;
    // "Todos los clientes" solo existe para bonificaciones (las condiciones son por cliente o tipo).
    if (clase === "C" && this.para === "T") this.form.get("para")!.setValue("C");
  }

  get nombreLineaBonif(): string {
    return this.lineas.find((l) => l.codigo === this.lineaBonif)?.nombre || this.lineaBonif;
  }

  /** Línea nueva: se vacían las filas y se cargan sus artículos para el selector. */
  elegirLineaBonif(linea: string): void {
    this.lineaBonif = linea;
    this.compra = [{ articulo: null, porCada: null }];
    this.regalosFilas = [{ articulo: null, cantidad: null }];
    this._cargarLineaBonif();
  }

  private _cargarLineaBonif(despues?: () => void): void {
    if (!this.lineaBonif) {
      this.opcionesLinea = [];
      this._artsLinea.clear();
      this._actualizarRegalos();
      return;
    }
    this.cargandoArticulos = true;
    this._catalogos
      .todosLosArticulos()
      .pipe(finalize(() => (this.cargandoArticulos = false)))
      .subscribe({
        next: (arts) => {
          const linea = this.lineaBonif.toUpperCase();
          const deLinea = arts
            .filter((a) => (a.CLASIFICACION_3 || "").toUpperCase() === linea)
            .sort((a, b) => a.DESCRIPCION.localeCompare(b.DESCRIPCION));
          this._artsLinea = new Map(
            deLinea.map((a) => [a.ARTICULO, { codigo: a.ARTICULO, nombre: a.DESCRIPCION, linea: a.CLASIFICACION_3 || "", sel: true }])
          );
          this.opcionesLinea = deLinea.map((a) => ({ valor: a.ARTICULO, texto: `${a.ARTICULO} · ${a.DESCRIPCION}` }));
          despues?.();
          this._actualizarRegalos();
        },
        error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudieron cargar los productos")),
      });
  }

  /** Mismo criterio que el backend (utils/precioFr.js): A código, L CLASIFICACION_3, T texto en el nombre. */
  private _incluye(pp: IPromocion["productos"][number], a: IArticuloSel): boolean {
    const v = String(pp.VALOR ?? "").trim().toUpperCase();
    if (!v) return false;
    if (pp.ALCANCE === "A") return a.codigo.toUpperCase() === v;
    if (pp.ALCANCE === "L") return a.linea.toUpperCase() === v;
    return a.nombre.toUpperCase().includes(v);
  }

  /** "Por cada" de la primera promoción de bonificación vigente que incluye el artículo. */
  private _porCadaSugerido(codigo: string): number | null {
    const art = this._artsLinea.get(codigo);
    if (!art) return null;
    for (const p of this.promosBonif) {
      const regla = p.productos.find((pp) => this._incluye(pp, art));
      if (regla) return Number(regla.CANTIDAD_MIN) || 1;
    }
    return null;
  }

  elegirCompra(i: number, codigo: string | number | null): void {
    const fila = this.compra[i];
    fila.articulo = codigo ? String(codigo) : null;
    if (fila.articulo && !fila.porCada) fila.porCada = this._porCadaSugerido(fila.articulo);
    this._actualizarRegalos();
  }

  agregarCompra(): void {
    this.compra = [...this.compra, { articulo: null, porCada: null }];
  }

  quitarCompra(i: number): void {
    this.compra = this.compra.filter((_, j) => j !== i);
    if (!this.compra.length) this.compra = [{ articulo: null, porCada: null }];
    this._actualizarRegalos();
  }

  /** Artículos de la línea que alguna promoción de bonificación vigente incluye. */
  get conPromocionEnLinea(): IArticuloSel[] {
    return [...this._artsLinea.values()].filter((a) => this.promosBonif.some((p) => p.productos.some((pp) => this._incluye(pp, a))));
  }

  /** Agrega de una vez los artículos de la línea que tienen promoción de bonificación. */
  agregarConPromocion(): void {
    const ya = new Set(this.compra.map((c) => c.articulo).filter(Boolean));
    const nuevos = this.conPromocionEnLinea
      .filter((a) => !ya.has(a.codigo))
      .map((a) => ({ articulo: a.codigo, porCada: this._porCadaSugerido(a.codigo) }));
    this.compra = [...this.compra.filter((c) => c.articulo), ...nuevos];
    if (!this.compra.length) this.compra = [{ articulo: null, porCada: null }];
    this._actualizarRegalos();
  }

  /** Regalos válidos: los de las promociones de bonificación vigentes que incluyen algún producto elegido. */
  private _actualizarRegalos(): void {
    const elegidos = this.compra
      .map((c) => (c.articulo ? this._artsLinea.get(c.articulo) : undefined))
      .filter((a): a is IArticuloSel => !!a);
    const validos = new Map<string, IRegaloValido>();
    for (const promo of this.promosBonif) {
      const regla = promo.productos.find((pp) => elegidos.some((a) => this._incluye(pp, a)));
      if (!regla) continue;
      for (const b of promo.bonificados) {
        const articulo = String(b.ARTICULO).trim();
        if (validos.has(articulo)) continue;
        validos.set(articulo, {
          articulo,
          descripcion: b.ARTICULO_DESCRIPCION || articulo,
          cantidad: Number(b.CANTIDAD) || 1,
          porCada: Number(regla.CANTIDAD_MIN) || 1,
          promo,
        });
      }
    }
    this.regalosValidos = [...validos.values()].sort((a, b) => a.descripcion.localeCompare(b.descripcion));
    this.opcionesRegalo = this.regalosValidos.map((r) => ({
      valor: r.articulo,
      texto: `${r.articulo} · ${r.descripcion} — ${r.cantidad} por cada ${r.porCada} (promoción ${r.promo.ID})`,
    }));
  }

  elegirRegaloFila(i: number, codigo: string | number | null): void {
    const fila = this.regalosFilas[i];
    fila.articulo = codigo ? String(codigo) : null;
    const valido = this.regalosValidos.find((r) => r.articulo === fila.articulo);
    if (valido && !fila.cantidad) fila.cantidad = valido.cantidad;
  }

  agregarRegaloFila(): void {
    this.regalosFilas = [...this.regalosFilas, { articulo: null, cantidad: null }];
  }

  quitarRegaloFila(i: number): void {
    this.regalosFilas = this.regalosFilas.filter((_, j) => j !== i);
    if (!this.regalosFilas.length) this.regalosFilas = [{ articulo: null, cantidad: null }];
  }

  /** Productos elegidos que ninguna promoción de bonificación vigente incluye. */
  get compraSinPromocion(): { nombre: string }[] {
    return this.compra
      .map((c) => (c.articulo ? this._artsLinea.get(c.articulo) : undefined))
      .filter((a): a is IArticuloSel => !!a)
      .filter((a) => !this.promosBonif.some((p) => p.productos.some((pp) => this._incluye(pp, a))))
      .map((a) => ({ nombre: a.nombre }));
  }

  /** Guarda la bonificación como promoción TIPO B para el cliente (DESTINO C) o el tipo de cliente (K). */
  private _guardarBonificacion(): void {
    const f = this.form.getRawValue();
    const porTipo = f.para === "K";
    const todos = f.para === "T";
    if (!todos && (porTipo ? !f.tipoCliente : !f.cliente)) {
      return this._aviso(porTipo ? "Elija el tipo de cliente" : "Seleccione un cliente de la lista");
    }
    if (!f.fechaInicio) return this._aviso("Indique la fecha de inicio");
    if (f.fechaFin && f.fechaFin < f.fechaInicio) return this._aviso("La fecha fin no puede ser menor que la fecha de inicio");
    const compra = this.compra.filter((c) => c.articulo);
    if (!compra.length) return this._aviso("Agregue al menos un producto que hay que comprar");
    if (new Set(compra.map((c) => c.articulo)).size !== compra.length) return this._aviso("Hay productos repetidos en «Productos que hay que comprar»");
    if (compra.some((c) => !Number.isInteger(Number(c.porCada)) || Number(c.porCada) < 1)) {
      return this._aviso("Indique «Por cada» (entero mayor a cero) en cada producto que hay que comprar");
    }
    const regalos = this.regalosFilas.filter((r) => r.articulo);
    if (!regalos.length) return this._aviso("Agregue al menos un producto que se regala");
    if (new Set(regalos.map((r) => r.articulo)).size !== regalos.length) return this._aviso("Hay regalos repetidos");
    const noValido = regalos.find((r) => !this.regalosValidos.some((v) => v.articulo === r.articulo));
    if (noValido) return this._aviso(`${noValido.articulo} no es un regalo válido según las promociones de los productos elegidos`);
    if (regalos.some((r) => !Number.isInteger(Number(r.cantidad)) || Number(r.cantidad) < 1)) {
      return this._aviso("Indique la cantidad gratis (entero mayor a cero) de cada regalo");
    }

    const valido = (a: string) => this.regalosValidos.find((v) => v.articulo === a)!;
    // Sin "vigente hasta": vence cuando vence la primera de las promociones de las que salen los regalos.
    const finPromos = regalos.map((r) => String(valido(r.articulo!).promo.FECHA_FIN).slice(0, 10)).sort()[0];
    const quien: string = todos ? "Todos los clientes" : porTipo ? this.nombreTipo(f.tipoCliente) : f.clienteNombre || f.cliente;
    const nombre = (c: string) => this._artsLinea.get(c)?.nombre || c;
    const textoRegalo = regalos.map((r) => `${r.cantidad} ${valido(r.articulo!).descripcion}`).join(" + ");
    // "Por cada 1 CREDELIO (cualquiera de 12 presentaciones) lleve 1 ASUNTOL…": deja claro que no hay que comprar todos.
    const porCadas = [...new Set(compra.map((c) => Number(c.porCada)))];
    let textoCompra: string;
    if (compra.length === 1) {
      textoCompra = nombre(compra[0].articulo!);
    } else {
      const primeras = compra.map((c) => nombre(c.articulo!).trim().split(/\s+/)[0].toUpperCase());
      const comun = primeras.every((p) => p === primeras[0]) ? primeras[0] : "";
      // Con "por cada" mayor a 1 la handheld no suma presentaciones distintas: se aclara en el título.
      const mismo = porCadas.some((n) => n > 1);
      textoCompra = comun
        ? `${comun} (${mismo ? "de una misma presentación" : `cualquiera de ${compra.length} presentaciones`})`
        : `${mismo ? "de un mismo producto" : `cualquiera de ${compra.length} productos`} de ${this.nombreLineaBonif}`;
    }
    const titulo =
      porCadas.length === 1
        ? `${quien} · Por cada ${porCadas[0]} ${textoCompra} lleve ${textoRegalo}`
        : `${quien} · Compre ${textoCompra} y lleve ${textoRegalo}`;
    const destino = porTipo
      ? { tipo: "K" as const, valor: String(f.tipoCliente), descripcion: this.nombreTipo(f.tipoCliente) }
      : { tipo: "C" as const, valor: String(f.cliente), descripcion: String(f.clienteNombre || "") };
    const destinoPromo = todos ? ("T" as const) : destino.tipo;
    const body: IPromocionBody = {
      titulo: titulo.slice(0, 120),
      descripcion: MARCA_BONIF,
      tipo: "B",
      fechaInicio: f.fechaInicio,
      fechaFin: f.fechaFin || finPromos,
      destino: destinoPromo,
      activa: f.activa ? "S" : "N",
      productos: compra.map((c) => ({
        alcance: "A" as Alcance,
        valor: c.articulo!,
        valorDescripcion: nombre(c.articulo!),
        cantidadMin: Number(c.porCada),
        descuento: null,
        precioEspecial: null,
      })),
      bonificados: regalos.map((r) => ({ articulo: r.articulo!, cantidad: Number(r.cantidad), descripcion: valido(r.articulo!).descripcion })),
      destinos: todos ? [] : [destino],
    };
    const editando = this.editandoPromo;
    const llamada = editando ? this._promos.updatePromocion(editando.ID, body) : this._promos.createPromocion(body);
    this.guardando = true;
    llamada.pipe(finalize(() => (this.guardando = false))).subscribe({
      next: (r) => {
        if (!r.success) return this._error(r.errors?.join(". ") || "No se pudo guardar");
        this._snotify.success(editando ? "Bonificación actualizada" : `Bonificación agregada para ${quien}`, {
          position: SnotifyPosition.rightTop,
        });
        this._despuesDeGuardar();
      },
      error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo guardar la bonificación")),
    });
  }

  /** Abre una bonificación especial en el formulario para editarla. */
  editarBonif(p: IPromocion): void {
    this.cancelar();
    this.editandoPromo = p;
    this.clase = "B";
    this.tab = TAB_AGREGAR;
    const d = p.destinos[0];
    const todos = p.DESTINO === "T";
    const porTipo = d?.TIPO === "K";
    const valor = String(d?.VALOR ?? "").trim();
    const fin = p.FECHA_FIN ? p.FECHA_FIN.slice(0, 10) : null;
    this.form.patchValue(
      {
        para: todos ? "T" : porTipo ? "K" : "C",
        tipoCliente: porTipo ? valor : "",
        cliente: porTipo ? "" : valor,
        clienteNombre: porTipo ? "" : d?.DESCRIPCION || "",
        fechaInicio: p.FECHA_INICIO.slice(0, 10),
        fechaFin: fin === SIN_VENCIMIENTO ? null : fin,
        activa: p.ACTIVA === "S",
      },
      { emitEvent: false }
    );
    this._ajustarPara();
    if (!porTipo && !todos) setTimeout(() => this.buscadorCliente?.fijarTexto(d?.DESCRIPCION ? `${valor} - ${d.DESCRIPCION}` : valor));
    this._catalogos.todosLosArticulos().subscribe((arts) => {
      const primero = arts.find((a) => a.ARTICULO === String(p.productos[0]?.VALOR ?? "").trim());
      this.lineaBonif = primero?.CLASIFICACION_3 || "";
      this._cargarLineaBonif(() => {
        this.compra = p.productos.map((x) => ({ articulo: String(x.VALOR).trim(), porCada: Number(x.CANTIDAD_MIN) || null }));
        this.regalosFilas = p.bonificados.map((b) => ({ articulo: String(b.ARTICULO).trim(), cantidad: Number(b.CANTIDAD) || null }));
      });
    });
  }

  /** "4 × ENDAL + 4 × BRAVECTO 1 MES 45 MG". */
  textoBonificados(p: IPromocion): string {
    return p.bonificados.map((b) => `${Number(b.CANTIDAD)} × ${b.ARTICULO_DESCRIPCION || b.ARTICULO}`).join(" + ");
  }

  /** "por cada 8" o, si cambia según el producto, "por cada 4 u 8". */
  porCadaTexto(productos: { porCada: number }[]): string {
    const valores = [...new Set(productos.map((p) => p.porCada))].sort((a, b) => a - b);
    return `por cada ${valores.join(" u ")}`;
  }

  nombresProductos(productos: { nombre: string }[], max = 4): string {
    const nombres = productos.map((p) => p.nombre);
    return nombres.length > max ? `${nombres.slice(0, max).join(", ")} y ${nombres.length - max} más` : nombres.join(", ");
  }

  fechaCorta(iso: string | null | undefined): string {
    if (!iso) return "";
    const [a, m, d] = iso.slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  }

  /** A quién va una promoción: nombre del tipo de cliente o el cliente. */
  destinoTexto(p: IPromocion): string {
    if (p.DESTINO === "T") return "Todos los clientes";
    return p.destinos
      .map((d) => (d.TIPO === "K" ? `Tipo ${this.nombreTipo(d.VALOR)}` : `${String(d.VALOR).trim()}${d.DESCRIPCION ? " - " + d.DESCRIPCION : ""}`))
      .join(", ");
  }

  /** Bonificaciones especiales que pasan los filtros de la lista. */
  get bonifEspecialesFiltradas(): IPromocion[] {
    const q = this.filtroTexto.trim().toUpperCase();
    return this.bonifEspeciales
      .filter((p) => !this.filtroEstado || p.ESTADO === this.filtroEstado)
      .filter((p) => !q || `${this.destinoTexto(p)} ${this.describirPromo(p)}`.toUpperCase().includes(q));
  }

  // ------------------------------------------------------------ lista

  cargar(): void {
    this._promos.getPromociones({}).subscribe({
      next: (ps) => {
        this.promosTipo = ps.filter((p) => p.DESTINO === "K" && (p.DESCRIPCION || "").trim() === MARCA_TIPO);
        const especial = (p: IPromocion) => (p.DESCRIPCION || "").trim() === MARCA_BONIF;
        this.bonifEspeciales = ps.filter((p) => p.TIPO === "B" && especial(p));
        // Origen de los regalos válidos: toda bonificación activa y vigente, también las creadas aquí
        // (así se pueden editar aunque la promoción de la que salieron se haya desactivado).
        this.promosBonif = ps.filter(
          (p) =>
            p.TIPO === "B" &&
            p.ACTIVA === "S" &&
            (p.ESTADO === "VIGENTE" || p.ESTADO === "PROGRAMADA") &&
            p.bonificados?.length > 0
        );
        this._actualizarRegalos();
        this.aplicarFiltros();
      },
      error: () => undefined,
    });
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

    // Por tipo de cliente (promociones marcadas), agrupadas por tipo.
    const porTipo = new Map<string, IGrupoTipo>();
    this.promosTipo
      .filter((p) => !this.filtroEstado || p.ESTADO === this.filtroEstado)
      .filter((p) => !q || [this.describirPromo(p), ...p.destinos.map((d) => this.nombreTipo(d.VALOR))].some((s) => s.toUpperCase().includes(q)))
      .forEach((p) =>
        p.destinos.forEach((d) => {
          const tipo = String(d.VALOR).trim();
          const g = porTipo.get(tipo) ?? { tipo, nombre: this.nombreTipo(tipo), promos: [] };
          g.promos.push(p);
          porTipo.set(tipo, g);
        })
      );
    this.gruposTipo = Array.from(porTipo.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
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

  get totalTipoFiltradas(): number {
    return this.gruposTipo.reduce((t, g) => t + g.promos.length, 0);
  }

  /** Texto de una condición por tipo (promoción de un solo producto). */
  describirPromo(p: IPromocion): string {
    const prod = p.productos[0];
    if (!prod) return p.TITULO;
    if (p.TIPO === "B") {
      const productos = p.productos.map((x) => ({ nombre: x.VALOR_DESCRIPCION || x.VALOR, porCada: Number(x.CANTIDAD_MIN) || 1 }));
      let texto = `${this.nombresProductos(productos, 3)}: ${this.porCadaTexto(productos)} se regala ${this.textoBonificados(p)}`;
      if (p.FECHA_FIN && p.FECHA_FIN.slice(0, 10) !== SIN_VENCIMIENTO) texto += ` · vigente hasta ${this.fechaCorta(p.FECHA_FIN)}`;
      return texto;
    }
    const alcanceTexto =
      p.productos.length > 1
        ? p.TITULO.split(" · ").slice(1).join(" · ") || `${p.productos.length} productos`
        : describirAlcance(prod.ALCANCE, prod.VALOR, prod.VALOR_DESCRIPCION);
    let texto = `${alcanceTexto}: `;
    texto += prod.DESCUENTO != null ? `hasta ${prod.DESCUENTO} %` : `precio especial $${Number(prod.PRECIO_ESPECIAL).toFixed(2)} sin IVA`;
    if (prod.CANTIDAD_MIN) texto += ` · a partir de ${prod.CANTIDAD_MIN} u.`;
    if (p.FECHA_FIN && p.FECHA_FIN.slice(0, 10) !== SIN_VENCIMIENTO) {
      const [a, m, d] = p.FECHA_FIN.slice(0, 10).split("-");
      texto += ` · vigente hasta ${d}/${m}/${a}`;
    }
    return texto;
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
    if (this.clase === "B") return this._guardarBonificacion();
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
      if (!this.seleccionados.length) return this._aviso("Marque al menos un producto");
    }

    this._guardarCondicion(f, body, extra);
  }

  /** Guarda la condición (descuento máximo / precio especial) por cliente o por tipo. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _guardarCondicion(f: any, body: ICondicionClienteBody, extra: { clienteNombre: string; valorDescripcion: string }): void {
    if (f.para === "K") {
      const parcial = body.alcance !== "A" && this.seleccionados.length < this.articulosAlcance.length;
      this._guardarPorTipo(body, f.tipoCliente, f.valorDescripcion, parcial ? this.seleccionados : null);
      return;
    }

    if (body.alcance !== "A") {
      const marcados = this.seleccionados;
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

  /** Condición por tipo de cliente: se guarda como promoción (DESTINO K) marcada con MARCA_TIPO. */
  /**
   * `marcados`: solo algunos productos de la línea / texto. La promoción admite varios productos, así
   * que se guarda UNA promoción con un producto por artículo marcado (en vez de toda la línea).
   */
  private _guardarPorTipo(
    c: ICondicionClienteBody,
    tipo: string,
    valorDescripcion: string,
    marcados: IArticuloSel[] | null
  ): void {
    const nombreValor =
      c.alcance === "A" ? valorDescripcion || c.valor : c.alcance === "L" ? this.nombreValor : c.valor.toUpperCase();
    const regla = { cantidadMin: c.cantidadMin, descuento: c.descuentoMax, precioEspecial: c.precioEspecial };
    const productos = marcados
      ? marcados.map((a) => ({ alcance: "A" as Alcance, valor: a.codigo, valorDescripcion: a.nombre, ...regla }))
      : [{ alcance: c.alcance, valor: c.alcance === "T" ? c.valor.toUpperCase() : c.valor, valorDescripcion: nombreValor, ...regla }];
    const sufijo = marcados ? ` (${marcados.length} de ${this.articulosAlcance.length} productos)` : "";
    const body: IPromocionBody = {
      titulo: `${this.nombreTipo(tipo)} · ${nombreValor}${sufijo}`.slice(0, 100),
      descripcion: MARCA_TIPO,
      tipo: c.precioEspecial != null ? "P" : "D",
      fechaInicio: c.fechaInicio,
      fechaFin: c.fechaFin || SIN_VENCIMIENTO,
      destino: "K",
      bonificados: [],
      activa: c.activa,
      productos,
      destinos: [{ tipo: "K", valor: tipo, descripcion: this.nombreTipo(tipo) }],
    };
    const llamada = this.editandoPromo ? this._promos.updatePromocion(this.editandoPromo.ID, body) : this._promos.createPromocion(body);
    this.guardando = true;
    llamada.pipe(finalize(() => (this.guardando = false))).subscribe({
      next: (r) => {
        if (!r.success) return this._error(r.errors?.join(". ") || "No se pudo guardar");
        this._snotify.success(
          this.editandoPromo ? "Condición por tipo actualizada" : `Condición agregada para ${this.nombreTipo(tipo)}`,
          { position: SnotifyPosition.rightTop }
        );
        this._despuesDeGuardar();
      },
      error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo guardar la condición")),
    });
  }

  private _despuesDeGuardar(): void {
    const eraEdicion = this.enEdicion;
    this.cancelar();
    this.cargar();
    if (eraEdicion) this.tab = TAB_CREADAS;
  }

  editar(c: ICondicionCliente): void {
    this.clase = "C";
    this.editando = c;
    this.editandoPromo = null;
    this.tab = TAB_AGREGAR;
    this.form.patchValue(
      { para: "C", tipoCliente: "", cliente: c.CLIENTE, clienteNombre: c.CLIENTE_NOMBRE, alcance: c.ALCANCE },
      { emitEvent: false }
    );
    this._ajustarPara();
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

  editarPromo(p: IPromocion): void {
    const prod = p.productos[0];
    if (!prod) return;
    if (p.productos.length > 1) {
      // Guardada con solo algunos productos: se abre como su línea, con esos productos marcados.
      this._catalogos.todosLosArticulos().subscribe((arts) => {
        const linea = arts.find((a) => a.ARTICULO === String(prod.VALOR).trim())?.CLASIFICACION_3 || "";
        this._preseleccion = new Set(p.productos.map((x) => String(x.VALOR).trim()));
        this._editarPromoComo(p, { ...prod, ALCANCE: "L", VALOR: linea, VALOR_DESCRIPCION: "" });
      });
      return;
    }
    this._editarPromoComo(p, prod);
  }

  private _editarPromoComo(p: IPromocion, prod: IPromocion["productos"][number]): void {
    this.clase = "C";
    this.editando = null;
    this.editandoPromo = p;
    this.tab = TAB_AGREGAR;
    this.form.patchValue(
      // valor se vacía aquí para que _ajustarPara no cargue la lista con el valor anterior.
      { para: "K", tipoCliente: String(p.destinos[0]?.VALOR ?? "").trim(), cliente: "", clienteNombre: "", alcance: prod.ALCANCE, valor: "" },
      { emitEvent: false }
    );
    this._ajustarPara();
    this._ajustarPrecioEspecial();
    const fin = p.FECHA_FIN ? p.FECHA_FIN.slice(0, 10) : null;
    this.form.patchValue({
      valor: prod.VALOR,
      valorDescripcion: prod.VALOR_DESCRIPCION,
      descuentoMax: prod.DESCUENTO,
      precioEspecial: prod.ALCANCE === "A" ? prod.PRECIO_ESPECIAL : null,
      cantidadMin: prod.CANTIDAD_MIN,
      fechaInicio: p.FECHA_INICIO.slice(0, 10),
      fechaFin: fin === SIN_VENCIMIENTO ? null : fin,
      notas: "",
      activa: p.ACTIVA === "S",
    });
    setTimeout(() => this.buscadorArticulo?.fijarTexto(prod.ALCANCE === "A" ? `${prod.VALOR} - ${prod.VALOR_DESCRIPCION}` : ""));
  }

  quitarPromo(p: IPromocion): void {
    this._confirmar(`¿Quitar "${this.describirPromo(p)}" para ${this.destinoTexto(p)}?`, () =>
      this._promos.deletePromocion(p.ID).subscribe({
        next: (r) => {
          if (!r.success) return this._error(r.errors?.join(". ") || "No se pudo quitar");
          this._snotify.info("Condición quitada", { position: SnotifyPosition.rightTop });
          if (this.editandoPromo?.ID === p.ID) this.cancelar();
          this.cargar();
        },
        error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo quitar")),
      })
    );
  }

  alternarPromo(p: IPromocion): void {
    const body = { ...PromocionApiService.aCuerpo(p), activa: p.ACTIVA === "S" ? "N" : "S" } as IPromocionBody;
    this._promos.updatePromocion(p.ID, body).subscribe({
      next: (r) => {
        if (!r.success) return this._error(r.errors?.join(". ") || "No se pudo actualizar");
        this.cargar();
      },
      error: (e: unknown) => this._error(mensajeErrorComercial(e, "No se pudo actualizar")),
    });
  }

  cancelar(): void {
    this.editando = null;
    this.editandoPromo = null;
    this.form.reset(
      {
        para: "C",
        tipoCliente: "",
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
    this._ajustarPara();
    this._ajustarPrecioEspecial();
    this.articulosAlcance = [];
    this.filtroProductos = "";
    this.clase = "C";
    this.lineaBonif = "";
    this.compra = [{ articulo: null, porCada: null }];
    this.regalosFilas = [{ articulo: null, cantidad: null }];
    this.opcionesLinea = [];
    this._artsLinea.clear();
    this.regalosValidos = [];
    this.opcionesRegalo = [];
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

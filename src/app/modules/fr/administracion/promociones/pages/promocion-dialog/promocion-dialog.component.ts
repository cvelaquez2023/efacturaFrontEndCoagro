import { Component, Inject, OnDestroy, OnInit } from "@angular/core";
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormGroup,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from "@angular/forms";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { Subscription } from "rxjs";
import {
  CatalogosComercialesService,
  mensajeErrorComercial,
} from "../../../condiciones-comerciales-shared/catalogos-comerciales.service";
import {
  ALCANCES,
  Alcance,
  DESTINOS,
  DestinoPromocion,
  IArticuloBusqueda,
  ICodigoNombre,
  IPromocion,
  IPromocionBody,
  TIPOS_PROMOCION,
  TipoDestino,
  TipoPromocion,
} from "../../../condiciones-comerciales-shared/condiciones-comerciales.model";
import { PromocionApiService } from "../../service/promocion-api.service";
import {
  ILineaNegocioClientes,
  LineasNegocioClientesService,
} from "../../../condiciones-comerciales-shared/lineas-negocio-clientes.service";

export interface IPromocionDialogData {
  promocion?: IPromocion;
  /** true = crear una nueva a partir de `promocion` (Duplicar). */
  duplicar?: boolean;
}

const fechasEnOrden = (grupo: AbstractControl): ValidationErrors | null => {
  const ini = grupo.get("fechaInicio")?.value;
  const fin = grupo.get("fechaFin")?.value;
  return ini && fin && fin < ini ? { fechas: true } : null;
};

@Component({
  selector: "app-promocion-dialog",
  templateUrl: "./promocion-dialog.component.html",
  styleUrls: [
    "../../../condiciones-comerciales-shared/_comercial.scss",
    "./promocion-dialog.component.scss",
  ],
})
export class PromocionDialogComponent implements OnInit, OnDestroy {
  constructor(
    @Inject(MAT_DIALOG_DATA) public data: IPromocionDialogData,
    private _ref: MatDialogRef<PromocionDialogComponent, IPromocion | undefined>,
    private _fb: FormBuilder,
    private _snotify: SnotifyService,
    private _api: PromocionApiService,
    private _catalogos: CatalogosComercialesService,
    private _lineasSrv: LineasNegocioClientesService
  ) {}

  /** Rutas de las líneas de negocio elegidas. */
  get rutasDeLineas(): string[] {
    const elegidas: string[] = this.form?.get("lineasNegocio")?.value ?? [];
    return [...new Set(this.lineasNegocio.filter((l) => elegidas.includes(l.codigo)).flatMap((l) => l.rutas))].sort();
  }

  /** Al editar: si las rutas de la promoción son justo las de una o varias líneas, se muestra como línea. */
  private _detectarLinea(): void {
    const p = this.data.promocion;
    if (!p || p.DESTINO !== "R") return;
    const rutas = new Set(p.destinos.filter((d) => d.TIPO === "R").map((d) => String(d.VALOR).trim()));
    const lineas = this.lineasNegocio.filter((l) => l.rutas.length && l.rutas.every((r) => rutas.has(r)));
    const union = new Set(lineas.flatMap((l) => l.rutas));
    if (lineas.length && union.size === rutas.size) {
      this.form.patchValue({ destino: "N", lineasNegocio: lineas.map((l) => l.codigo) });
    }
  }

  readonly tipos = TIPOS_PROMOCION;
  /**
   * "Línea de negocio" (N) es solo de la pantalla: al guardar se convierte en destino R con las rutas de
   * los vendedores de las líneas elegidas, que es lo que el backend y la handheld ya entienden.
   */
  readonly destinos: { codigo: string; nombre: string }[] = [
    ...DESTINOS.slice(0, 2),
    { codigo: "N", nombre: "Línea de negocio" },
    ...DESTINOS.slice(2),
  ];
  lineasNegocio: ILineaNegocioClientes[] = [];
  readonly alcances = ALCANCES;

  form!: FormGroup;
  lineas: ICodigoNombre[] = [];
  rutas: ICodigoNombre[] = [];
  tiposCliente: ICodigoNombre[] = [];
  /** Clientes elegidos cuando el destino es 'C'. */
  clientes: ICodigoNombre[] = [];
  /** Texto inicial de cada buscador de artículo de la tabla de productos (al editar). */
  textosProducto: string[] = [];
  /** Texto inicial de cada buscador de artículo regalado (al editar). */
  textosBonificado: string[] = [];
  guardando = false;
  private _subs: Subscription[] = [];

  get editando(): boolean {
    return !!this.data.promocion && !this.data.duplicar;
  }

  get productos(): FormArray {
    return this.form.get("productos") as FormArray;
  }

  get bonificados(): FormArray {
    return this.form.get("bonificados") as FormArray;
  }

  get tipo(): TipoPromocion {
    return this.form.get("tipo")!.value;
  }

  /** Bonificación con % de descuento en algún producto (caso "regalo + descuento" del backend). */
  get llevaDescuento(): boolean {
    return (
      this.tipo === "B" &&
      this.productos.controls.some((f) => {
        const v = f.get("descuento")!.value;
        return v !== null && v !== "" && Number(v) > 0;
      })
    );
  }

  get destino(): DestinoPromocion {
    return this.form.get("destino")!.value;
  }

  ngOnInit(): void {
    const p = this.data.promocion;
    this.form = this._fb.group(
      {
        titulo: [p ? (this.data.duplicar ? `${p.TITULO} (copia)` : p.TITULO) : "", [Validators.required, Validators.maxLength(120)]],
        descripcion: [p?.DESCRIPCION ?? "", Validators.maxLength(500)],
        tipo: [p?.TIPO ?? ("D" as TipoPromocion), Validators.required],
        // Al duplicar se dejan las fechas vacías para obligar a escoger la nueva temporada.
        fechaInicio: [p && !this.data.duplicar ? p.FECHA_INICIO : "", Validators.required],
        fechaFin: [p && !this.data.duplicar ? p.FECHA_FIN : "", Validators.required],
        destino: [p?.DESTINO ?? ("T" as DestinoPromocion), Validators.required],
        rutas: [p?.destinos.filter((d) => d.TIPO === "R").map((d) => d.VALOR) ?? []],
        tiposCliente: [p?.destinos.filter((d) => d.TIPO === "K").map((d) => d.VALOR) ?? []],
        lineasNegocio: [[] as string[]],
        activa: [p ? p.ACTIVA === "S" : true],
        productos: this._fb.array([]),
        bonificados: this._fb.array([]),
      },
      { validators: fechasEnOrden }
    );
    this.clientes = (p?.destinos ?? [])
      .filter((d) => d.TIPO === "C")
      .map((d) => ({ codigo: d.VALOR, nombre: d.DESCRIPCION || d.VALOR }));
    (p?.bonificados ?? []).forEach((b) => this.agregarBonificado(b.ARTICULO, b.ARTICULO_DESCRIPCION, b.CANTIDAD));
    if (!this.bonificados.length) this.agregarBonificado();
    (p?.productos ?? []).forEach((x) =>
      this.agregarProducto(x.ALCANCE, x.VALOR, x.VALOR_DESCRIPCION, x.CANTIDAD_MIN, x.DESCUENTO, x.PRECIO_ESPECIAL)
    );
    if (!this.productos.length) this.agregarProducto();

    this._ajustarValidadores();
    this._subs.push(this.form.get("tipo")!.valueChanges.subscribe(() => this._ajustarValidadores()));

    this._catalogos.getLineas().subscribe((l) => (this.lineas = l));
    this._catalogos.getRutas().subscribe((r) => (this.rutas = r));
    this._catalogos.getTiposCliente().subscribe((t) => (this.tiposCliente = t));
    this._lineasSrv.getLineas().subscribe((l) => {
      this.lineasNegocio = l;
      this._detectarLinea();
    });
  }

  ngOnDestroy(): void {
    this._subs.forEach((s) => s.unsubscribe());
  }

  agregarProducto(
    alcance: Alcance = "A",
    valor = "",
    valorDescripcion = "",
    cantidadMin: number | null = null,
    descuento: number | null = null,
    precioEspecial: number | null = null
  ): void {
    const fila = this._fb.group({
      alcance: [alcance, Validators.required],
      valor: [valor, Validators.required],
      valorDescripcion: [valorDescripcion],
      cantidadMin: [cantidadMin],
      descuento: [descuento],
      precioEspecial: [precioEspecial],
    });
    this._subs.push(
      fila.get("alcance")!.valueChanges.subscribe(() => {
        fila.patchValue({ valor: "", valorDescripcion: "" }, { emitEvent: false });
        const i = this.productos.controls.indexOf(fila);
        if (i >= 0) this.textosProducto[i] = "";
      })
    );
    this.productos.push(fila);
    this.textosProducto.push(alcance === "A" && valor ? `${valor} - ${valorDescripcion}` : "");
    if (this.form) this._ajustarValidadores();
  }

  /**
   * Validadores de cada producto según el tipo de promoción. Se fijan aquí y no con `required` en el
   * template: al ocultar un campo con *ngIf (p. ej. Descuento % al pasar a Bonificación) Angular deja
   * su validador puesto y el formulario quedaba inválido sin ningún campo rojo visible, así que
   * "Guardar" no hacía nada.
   */
  private _ajustarValidadores(): void {
    const tipo = this.tipo;
    this.productos.controls.forEach((fila) => {
      const poner = (campo: string, validadores: ValidatorFn[]) => {
        const c = fila.get(campo)!;
        c.setValidators(validadores);
        c.updateValueAndValidity({ emitEvent: false });
      };
      poner("cantidadMin", tipo === "B" ? [Validators.required, Validators.min(1)] : [Validators.min(1)]);
      // En bonificación (B) el % es opcional: la app da el regalo y además ese descuento en la línea
      // del producto comprado (al llegar a "Por cada"), igual que en una promoción de descuento.
      poner(
        "descuento",
        tipo === "D"
          ? [Validators.required, Validators.min(0.01), Validators.max(100)]
          : tipo === "B"
          ? [Validators.min(0.01), Validators.max(100)]
          : []
      );
      poner("precioEspecial", tipo === "P" ? [Validators.required, Validators.min(0.0001)] : []);
    });
  }

  quitarProducto(i: number): void {
    this.productos.removeAt(i);
    this.textosProducto.splice(i, 1);
  }

  filaProducto(i: number): FormGroup {
    return this.productos.at(i) as FormGroup;
  }

  elegirArticuloProducto(i: number, item: IArticuloBusqueda | ICodigoNombre | null): void {
    this.filaProducto(i).patchValue({ valor: item?.codigo ?? "", valorDescripcion: item?.nombre ?? "" });
  }

  agregarBonificado(articulo = "", descripcion = "", cantidad: number | null = 1): void {
    this.bonificados.push(
      this._fb.group({
        articulo: [articulo],
        descripcion: [descripcion],
        cantidad: [cantidad, [Validators.min(1)]],
      })
    );
    this.textosBonificado.push(articulo ? `${articulo} - ${descripcion}` : "");
  }

  quitarBonificado(i: number): void {
    this.bonificados.removeAt(i);
    this.textosBonificado.splice(i, 1);
  }

  filaBonificado(i: number): FormGroup {
    return this.bonificados.at(i) as FormGroup;
  }

  elegirBonificado(i: number, item: IArticuloBusqueda | ICodigoNombre | null): void {
    this.filaBonificado(i).patchValue({ articulo: item?.codigo ?? "", descripcion: item?.nombre ?? "" });
  }

  agregarCliente(item: IArticuloBusqueda | ICodigoNombre | null): void {
    if (!item || this.clientes.some((c) => c.codigo === item.codigo)) return;
    this.clientes = [...this.clientes, { codigo: item.codigo, nombre: item.nombre }];
  }

  quitarCliente(codigo: string): void {
    this.clientes = this.clientes.filter((c) => c.codigo !== codigo);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this._aviso(
        this.form.errors?.['fechas']
          ? "La fecha fin no puede ser menor que la fecha de inicio"
          : "Revise los campos marcados en rojo"
      );
      return;
    }
    const f = this.form.value;
    const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
    const tipo = f.tipo as TipoPromocion;
    const porLinea = (f.destino as string) === "N";
    if (porLinea && !this.rutasDeLineas.length) {
      this._aviso("Elija al menos una línea de negocio con rutas asignadas");
      return;
    }
    const destino = (porLinea ? "R" : f.destino) as DestinoPromocion;
    const destinos: { tipo: TipoDestino; valor: string; descripcion?: string }[] =
      destino === "R"
        ? ((porLinea ? this.rutasDeLineas : f.rutas) as string[]).map((valor) => ({
            tipo: "R",
            valor,
            descripcion: this.rutas.find((r) => r.codigo === valor)?.nombre,
          }))
        : destino === "K"
        ? (f.tiposCliente as string[]).map((valor) => ({
            tipo: "K",
            valor,
            descripcion: this.tiposCliente.find((t) => t.codigo === valor)?.nombre,
          }))
        : destino === "C"
        ? this.clientes.map((c) => ({ tipo: "C", valor: c.codigo, descripcion: c.nombre }))
        : [];
    const body: IPromocionBody = {
      titulo: String(f.titulo).trim(),
      descripcion: f.descripcion?.trim() || null,
      tipo,
      fechaInicio: f.fechaInicio,
      fechaFin: f.fechaFin,
      destino,
      bonificados:
        tipo === "B"
          ? (f.bonificados as { articulo: string; descripcion: string; cantidad: unknown }[])
              .filter((b) => String(b.articulo ?? "").trim())
              .map((b) => ({
                articulo: String(b.articulo).trim(),
                cantidad: num(b.cantidad),
                descripcion: b.descripcion,
              }))
          : [],
      activa: f.activa ? "S" : "N",
      productos: (f.productos as {
        alcance: Alcance;
        valor: string;
        valorDescripcion: string;
        cantidadMin: unknown;
        descuento: unknown;
        precioEspecial: unknown;
      }[]).map((x) => ({
        alcance: x.alcance,
        valor: String(x.valor ?? "").trim(),
        cantidadMin: num(x.cantidadMin),
        descuento: tipo === "D" || tipo === "B" ? num(x.descuento) : null,
        precioEspecial: tipo === "P" ? num(x.precioEspecial) : null,
        valorDescripcion: x.valorDescripcion,
      })),
      destinos,
    };
    if (tipo === "B") {
      // Mismas reglas que el backend, antes de enviar (así el mensaje es claro).
      const faltan: string[] = [];
      if (body.productos.some((x) => !(x.cantidadMin != null && x.cantidadMin > 0)))
        faltan.push('Indique en cada producto "Por cada" cuántas unidades hay que comprar');
      if (!body.bonificados.length) faltan.push("Agregue al menos un producto que se regala");
      const codigos = body.bonificados.map((b) => b.articulo.toUpperCase());
      if (new Set(codigos).size !== codigos.length) faltan.push("Hay un producto regalado repetido");
      if (body.bonificados.some((b) => !(b.cantidad != null && Number.isInteger(b.cantidad) && b.cantidad > 0)))
        faltan.push("La cantidad gratis debe ser un entero mayor a cero");
      // Bonificación + descuento (backend): el % es opcional, mayor que 0 y hasta 100; precio especial no.
      if (body.productos.some((x) => x.descuento != null && !(x.descuento > 0 && x.descuento <= 100)))
        faltan.push("El descuento de cada producto debe ser mayor que 0 y hasta 100 (o déjelo vacío)");
      if (faltan.length) {
        this._aviso(faltan.join(". "));
        return;
      }
    }
    const llamada = this.editando
      ? this._api.updatePromocion(this.data.promocion!.ID, body)
      : this._api.createPromocion(body);
    this.guardando = true;
    llamada.subscribe({
      next: (r) => {
        this.guardando = false;
        if (!r.success || !r.result) {
          this._snotify.error(r.errors?.join(". ") || "No se pudo guardar", {
            position: SnotifyPosition.rightTop,
          });
          return;
        }
        this._snotify.success(this.editando ? "Promoción actualizada" : "Promoción creada", {
          position: SnotifyPosition.rightTop,
        });
        this._ref.close(r.result);
      },
      error: (e: unknown) => {
        this.guardando = false;
        this._snotify.error(mensajeErrorComercial(e, "No se pudo guardar la promoción"), {
          position: SnotifyPosition.rightTop,
        });
      },
    });
  }

  cerrar(): void {
    this._ref.close();
  }

  private _aviso(texto: string): void {
    this._snotify.warning(texto, { position: SnotifyPosition.rightTop });
  }
}

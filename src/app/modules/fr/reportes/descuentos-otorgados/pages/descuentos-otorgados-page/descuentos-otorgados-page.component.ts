import { Component, OnInit } from "@angular/core";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { RutaApiService } from "../../../../rutas/rutas/service/ruta-api.service";
import { exportarCsv, fmtFecha, fmtFechaHora, hoyIso, IColumnaExport, inicioMesIso } from "../../../shared/reporte-utils";
import { abrirReportePdf, IColumnaPdf } from "../../../shared/reporte-pdf";
import { DescuentosOtorgadosApiService, IDescuentoOtorgado } from "../../service/descuentos-otorgados-api.service";

export type AgruparPor = "linea" | "proveedor";

/** Fila del resumen: una por línea de negocio o proveedor. */
export interface IGrupoDescuento {
  clave: string;
  nombre: string;
  pedidos: number;
  clientes: number;
  lineas: number;
  montoBruto: number;
  montoDesc: number;
}

const money = (n: number): string => `$${(n || 0).toFixed(2)}`;

/**
 * Reportes → Descuentos por Línea / Proveedor: qué pedidos y qué clientes recibieron descuento, agrupado
 * por línea de negocio o por proveedor del artículo. Datos de los pedidos de las handhelds.
 */
@Component({
  selector: "app-descuentos-otorgados-page",
  templateUrl: "./descuentos-otorgados-page.component.html",
  styleUrls: ["./descuentos-otorgados-page.component.scss"],
})
export class DescuentosOtorgadosPageComponent implements OnInit {
  constructor(
    private _api: DescuentosOtorgadosApiService,
    private _rutasApi: RutaApiService,
    private _snotify: SnotifyService
  ) {}

  readonly fmtFechaHora = fmtFechaHora;
  readonly money = money;
  readonly columnas = ["pedido", "fecha", "ruta", "cliente", "articulo", "linea", "proveedor", "porc", "monto"];

  desde = inicioMesIso();
  hasta = hoyIso();
  ruta = "";
  agruparPor: AgruparPor = "linea";
  rutas: { RUTA: string; DESCRIPCION: string }[] = [];

  cargando = false;
  consultado = false;
  filas: IDescuentoOtorgado[] = [];
  grupos: IGrupoDescuento[] = [];
  /** Grupo elegido en el resumen; vacío = todos. */
  grupoActivo = "";

  ngOnInit(): void {
    this._rutasApi.getRutas().subscribe((r) => {
      this.rutas = (r.result || [])
        .map((x) => ({ RUTA: String(x.RUTA).trim(), DESCRIPCION: x.DESCRIPCION }))
        .sort((a, b) => a.RUTA.localeCompare(b.RUTA));
    });
    this.consultar();
  }

  get etiquetaGrupo(): string {
    return this.agruparPor === "linea" ? "Línea de negocio" : "Proveedor";
  }

  get detalle(): IDescuentoOtorgado[] {
    return this.grupoActivo ? this.filas.filter((f) => this._clave(f) === this.grupoActivo) : this.filas;
  }

  get totalDescuento(): number {
    return this.filas.reduce((s, f) => s + f.montoDesc, 0);
  }

  get totalPedidos(): number {
    return new Set(this.filas.map((f) => `${f.cia}|${f.pedido}`)).size;
  }

  get totalClientes(): number {
    return new Set(this.filas.map((f) => f.cliente)).size;
  }

  consultar(): void {
    if (!this.desde || !this.hasta || this.desde > this.hasta) {
      this._snotify.warning("Revise el rango de fechas", { position: SnotifyPosition.rightTop });
      return;
    }
    this.cargando = true;
    this.grupoActivo = "";
    this._api.getDescuentos(this.desde, this.hasta, this.ruta).subscribe({
      next: (filas) => {
        this.cargando = false;
        this.consultado = true;
        this.filas = filas;
        this.agrupar();
      },
      error: () => {
        this.cargando = false;
        this._snotify.error("No se pudo consultar los pedidos", { position: SnotifyPosition.rightTop });
      },
    });
  }

  agrupar(): void {
    this.grupoActivo = "";
    const mapa = new Map<string, { g: IGrupoDescuento; pedidos: Set<string>; clientes: Set<string> }>();
    for (const f of this.filas) {
      const clave = this._clave(f);
      if (!mapa.has(clave)) {
        mapa.set(clave, {
          g: { clave, nombre: this._nombre(f), pedidos: 0, clientes: 0, lineas: 0, montoBruto: 0, montoDesc: 0 },
          pedidos: new Set(),
          clientes: new Set(),
        });
      }
      const x = mapa.get(clave)!;
      x.pedidos.add(`${f.cia}|${f.pedido}`);
      x.clientes.add(f.cliente);
      x.g.lineas++;
      x.g.montoBruto += f.montoBruto;
      x.g.montoDesc += f.montoDesc;
    }
    this.grupos = [...mapa.values()]
      .map((x) => ({ ...x.g, pedidos: x.pedidos.size, clientes: x.clientes.size }))
      .sort((a, b) => b.montoDesc - a.montoDesc);
  }

  elegirGrupo(g: IGrupoDescuento): void {
    this.grupoActivo = this.grupoActivo === g.clave ? "" : g.clave;
  }

  nombreGrupoActivo(): string {
    return this.grupos.find((g) => g.clave === this.grupoActivo)?.nombre ?? "";
  }

  private _clave(f: IDescuentoOtorgado): string {
    return this.agruparPor === "linea" ? f.lineaCodigo || f.lineaNombre || "-" : f.proveedorCodigo || f.proveedorNombre || "-";
  }

  private _nombre(f: IDescuentoOtorgado): string {
    const [codigo, nombre] =
      this.agruparPor === "linea" ? [f.lineaCodigo, f.lineaNombre] : [f.proveedorCodigo, f.proveedorNombre];
    if (!codigo && !nombre) return "(sin clasificar)";
    return nombre && codigo && nombre !== codigo ? `${nombre} (${codigo})` : nombre || codigo;
  }

  // ------------------------------------------------------------------ exportar

  private get _columnasDetalle(): IColumnaExport[] {
    return [
      { header: "Tipo", valor: (f: IDescuentoOtorgado) => f.tipoDoc },
      { header: "Pedido", valor: (f: IDescuentoOtorgado) => f.pedido },
      { header: "Fecha", valor: (f: IDescuentoOtorgado) => fmtFechaHora(f.fecha) },
      { header: "Ruta", valor: (f: IDescuentoOtorgado) => f.ruta },
      { header: "Cliente", valor: (f: IDescuentoOtorgado) => f.cliente },
      { header: "Nombre cliente", valor: (f: IDescuentoOtorgado) => f.clienteNombre },
      { header: "Artículo", valor: (f: IDescuentoOtorgado) => f.articulo },
      { header: "Descripción", valor: (f: IDescuentoOtorgado) => f.descripcion },
      { header: "Línea de negocio", valor: (f: IDescuentoOtorgado) => f.lineaNombre || f.lineaCodigo },
      { header: "Proveedor", valor: (f: IDescuentoOtorgado) => f.proveedorNombre || f.proveedorCodigo },
      { header: "% desc.", valor: (f: IDescuentoOtorgado) => f.porcDesc },
      { header: "Monto desc.", valor: (f: IDescuentoOtorgado) => f.montoDesc.toFixed(2) },
    ];
  }

  excel(): void {
    exportarCsv(`descuentos-por-${this.agruparPor}-${this.desde}-${this.hasta}`, this._columnasDetalle, this.detalle);
  }

  pdf(): void {
    const ventana = window.open("", "_blank");
    const columnasGrupo: IColumnaPdf[] = [
      { header: this.etiquetaGrupo, valor: (g: IGrupoDescuento) => g.nombre, width: "*" },
      { header: "Pedidos", valor: (g: IGrupoDescuento) => g.pedidos, alignment: "center" },
      { header: "Clientes", valor: (g: IGrupoDescuento) => g.clientes, alignment: "center" },
      { header: "Líneas", valor: (g: IGrupoDescuento) => g.lineas, alignment: "center" },
      { header: "Descuento", valor: (g: IGrupoDescuento) => money(g.montoDesc), alignment: "right" },
    ];
    const columnasDetalle: IColumnaPdf[] = [
      { header: "Pedido", valor: (f: IDescuentoOtorgado) => f.pedido },
      { header: "Fecha", valor: (f: IDescuentoOtorgado) => fmtFechaHora(f.fecha) },
      { header: "Ruta", valor: (f: IDescuentoOtorgado) => f.ruta },
      { header: "Cliente", valor: (f: IDescuentoOtorgado) => `(${f.cliente}) ${f.clienteNombre}`, width: "*" },
      { header: "Artículo", valor: (f: IDescuentoOtorgado) => (f.articulo ? `${f.articulo} ${f.descripcion}` : f.descripcion), width: "*" },
      { header: "Línea de negocio", valor: (f: IDescuentoOtorgado) => f.lineaNombre || f.lineaCodigo },
      { header: "Proveedor", valor: (f: IDescuentoOtorgado) => f.proveedorNombre || f.proveedorCodigo },
      { header: "%", valor: (f: IDescuentoOtorgado) => f.porcDesc, alignment: "right" },
      { header: "Descuento", valor: (f: IDescuentoOtorgado) => money(f.montoDesc), alignment: "right" },
    ];
    const filtros = [`Fechas: ${fmtFecha(this.desde + "T00:00")} al ${fmtFecha(this.hasta + "T00:00")}`];
    if (this.ruta) filtros.push(`Ruta: ${this.ruta}`);
    if (this.grupoActivo) filtros.push(`${this.etiquetaGrupo}: ${this.nombreGrupoActivo()}`);
    abrirReportePdf(
      {
        titulo: `Descuentos por ${this.etiquetaGrupo}`,
        filtros,
        horizontal: true,
        secciones: [
          { titulo: `Resumen por ${this.etiquetaGrupo.toLowerCase()}`, columnas: columnasGrupo, filas: this.grupos },
          { titulo: "Detalle de pedidos y clientes", columnas: columnasDetalle, filas: this.detalle },
        ],
      },
      ventana
    );
  }
}

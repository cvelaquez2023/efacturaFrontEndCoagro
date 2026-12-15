import { Component, Inject, OnInit } from "@angular/core";
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from "@angular/material/dialog";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { CatalogosComercialesService } from "../../../condiciones-comerciales-shared/catalogos-comerciales.service";
import { ClientesPotencialesApiService } from "../../clientes-potenciales-api.service";
import { IClientePotencial, nombreDia, valor } from "../../clientes-potenciales.model";
import { confirmarRechazo, potencialYaNoExiste } from "../../acciones-potencial";
import { ConvertirPotencialDialogComponent, IResultadoConversion } from "../convertir-potencial-dialog/convertir-potencial-dialog.component";

export type IResultadoDetalle =
  | { accion: "convertido"; conversion: IResultadoConversion }
  | { accion: "rechazado" }
  | { accion: "noExiste" };

interface ICampo {
  etiqueta: string;
  valor: string;
  ancho?: boolean;
}

/** Detalle de un cliente potencial (GET /fr/clientePotencial/:codClt) con Convertir y Rechazar. */
@Component({
  selector: "app-potencial-detalle-dialog",
  templateUrl: "./potencial-detalle-dialog.component.html",
  styleUrls: ["./potencial-detalle-dialog.component.scss"],
})
export class PotencialDetalleDialogComponent implements OnInit {
  p: IClientePotencial;
  cargando = true;
  rechazando = false;
  private _tipos = new Map<string, string>();

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: { potencial: IClientePotencial },
    private _ref: MatDialogRef<PotencialDetalleDialogComponent, IResultadoDetalle>,
    private _api: ClientesPotencialesApiService,
    private _catalogos: CatalogosComercialesService,
    private _dialog: MatDialog,
    private _snotify: SnotifyService
  ) {
    this.p = data.potencial;
  }

  ngOnInit(): void {
    this._catalogos.getTiposCliente().subscribe((tipos) => {
      this._tipos = new Map(tipos.map((t) => [t.codigo, t.nombre]));
    });
    this._api.uno(this.p.COD_CLT).subscribe({
      next: (r) => {
        this.cargando = false;
        if (!r.success) {
          this._snotify.error((r.errors || []).join(". ") || "No se pudo consultar el cliente potencial", {
            position: SnotifyPosition.rightTop,
            timeout: 8000,
          });
          if (potencialYaNoExiste(r.errors)) this._ref.close({ accion: "noExiste" });
          return;
        }
        if (r.result) this.p = r.result;
      },
      error: () => (this.cargando = false),
    });
  }

  get nombre(): string {
    return String(this.p.NOM_CLT || this.p.RAZONSOCIAL || this.p.ALIAS || "").trim() || this.p.COD_CLT;
  }

  get tipoCliente(): string {
    const cod = String(this.p.TIPO_CLI ?? "").trim();
    if (!cod) return "—";
    const nombre = this._tipos.get(cod);
    return nombre ? `${nombre} (${cod})` : cod;
  }

  get coordenadas(): string {
    const lat = String(this.p.LATITUD ?? "").trim();
    const lng = String(this.p.LONGITUD ?? "").trim();
    return lat && lng ? `${lat}, ${lng}` : "—";
  }

  get grupos(): { titulo: string; icono: string; campos: ICampo[] }[] {
    const p = this.p;
    const actividad = [p.codActividad, p.desActividad].filter((x) => String(x ?? "").trim()).join(" – ");
    return [
      {
        titulo: "General",
        icono: "badge",
        campos: [
          { etiqueta: "Código provisional", valor: valor(p.COD_CLT) },
          { etiqueta: "Nombre", valor: valor(p.NOM_CLT) },
          { etiqueta: "Nombre comercial (alias)", valor: valor(p.ALIAS) },
          { etiqueta: "Tipo de cliente", valor: this.tipoCliente },
          { etiqueta: "Nivel de precio", valor: valor(p.NIVEL_PRECIO) },
        ],
      },
      {
        titulo: "Fiscal",
        icono: "receipt_long",
        campos: [
          { etiqueta: "Razón social", valor: valor(p.RAZONSOCIAL), ancho: true },
          { etiqueta: "NIT", valor: valor(p.NIT) },
          { etiqueta: "NRC", valor: valor(p.NRC) },
          { etiqueta: "Tipo de documento", valor: valor(p.SUBTIPODOC) },
          { etiqueta: "Actividad económica", valor: valor(actividad), ancho: true },
        ],
      },
      {
        titulo: "Contacto",
        icono: "contact_phone",
        campos: [
          { etiqueta: "Contacto", valor: valor(p.NOM_CTO) },
          { etiqueta: "Teléfono", valor: valor(p.NUM_TEL) },
          { etiqueta: "Correo", valor: valor(p.CORREO) },
          { etiqueta: "Encargado de compras", valor: valor(p.nomEncargadoCompras) },
          { etiqueta: "Tel. encargado de compras", valor: valor(p.telEncargadoCompras) },
          { etiqueta: "Encargado de pagos", valor: valor(p.nomEncargadoPagos) },
          { etiqueta: "Tel. encargado de pagos", valor: valor(p.telEncargadoPagos) },
        ],
      },
      {
        titulo: "Ubicación",
        icono: "place",
        campos: [
          { etiqueta: "Departamento", valor: valor(p.DEPARTAMENTO) },
          { etiqueta: "Municipio", valor: valor(p.MUNICIPIO) },
          { etiqueta: "Distrito", valor: valor(p.DISTRITO) },
          { etiqueta: "Dirección", valor: valor(p.DIR_CLT), ancho: true },
          { etiqueta: "Coordenadas", valor: this.coordenadas },
        ],
      },
      {
        titulo: "Ruta",
        icono: "alt_route",
        campos: [
          { etiqueta: "Ruta", valor: valor([p.RUTA, p.RUTA_DESCRIPCION].filter((x) => String(x ?? "").trim()).join(" – ")) },
          { etiqueta: "Día de visita", valor: nombreDia(p.DIA) || "—" },
          { etiqueta: "Orden", valor: valor(p.ORDEN) },
          { etiqueta: "Vendedor", valor: valor([p.AGENTE, p.AGENTE_NOMBRE].filter((x) => String(x ?? "").trim()).join(" – ")) },
          { etiqueta: "Handheld", valor: valor(p.HANDHELD) },
          { etiqueta: "Visitas", valor: String(p.VISITAS ?? 0) },
          { etiqueta: "Cotizaciones", valor: String(p.COTIZACIONES ?? 0) },
        ],
      },
    ];
  }

  abrirMapa(): void {
    if (this.p.MAPA) window.open(this.p.MAPA, "_blank", "noopener");
  }

  convertir(): void {
    this._dialog
      .open(ConvertirPotencialDialogComponent, { width: "640px", maxWidth: "96vw", data: { potencial: this.p }, disableClose: true, autoFocus: false })
      .afterClosed()
      .subscribe((r?: IResultadoConversion) => {
        if (!r) return;
        this._ref.close("result" in r ? { accion: "convertido", conversion: r } : { accion: "noExiste" });
      });
  }

  rechazar(): void {
    confirmarRechazo(this._snotify, this._api, this.p, {
      inicio: () => (this.rechazando = true),
      fin: () => (this.rechazando = false),
      listo: () => this._ref.close({ accion: "rechazado" }),
      noExiste: () => this._ref.close({ accion: "noExiste" }),
    });
  }
}

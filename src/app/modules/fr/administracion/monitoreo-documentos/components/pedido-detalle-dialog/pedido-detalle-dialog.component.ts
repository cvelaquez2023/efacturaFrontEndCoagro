import { Component, Inject, OnInit } from "@angular/core";
import { MAT_DIALOG_DATA } from "@angular/material/dialog";
import {
  estadoErpPedido,
  IDetallePedido,
  ILineaPedidoDetalle,
  netoLinea,
  PedidoDetalleApiService,
  tipoDocumentoPedido,
} from "./pedido-detalle";
import { abrirPdfPedido } from "./pdf-pedido";

export interface IPedidoDetalleDialogData {
  cia: string;
  pedido: string;
}

/** Detalle de un pedido de la handheld (encabezado y líneas) desde el Monitoreo de Documentos. */
@Component({
  selector: "app-pedido-detalle-dialog",
  templateUrl: "./pedido-detalle-dialog.component.html",
  styleUrls: ["./pedido-detalle-dialog.component.scss"],
})
export class PedidoDetalleDialogComponent implements OnInit {
  detalle: IDetallePedido | null = null;
  cargando = true;
  error = "";

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: IPedidoDetalleDialogData,
    private _api: PedidoDetalleApiService
  ) {}

  ngOnInit(): void {
    this._api.getDetalle(this.data.cia, this.data.pedido).subscribe({
      next: (d) => {
        this.detalle = d;
        this.cargando = false;
      },
      error: (e: unknown) => {
        this.error = e instanceof Error && e.message ? e.message : "No se pudo consultar el pedido";
        this.cargando = false;
      },
    });
  }

  get tipo(): string {
    return tipoDocumentoPedido(this.detalle?.encabezado.TIP_DOC);
  }

  get estado(): string {
    return estadoErpPedido(this.detalle?.encabezado.DOC_PRO);
  }

  get cargadoErp(): boolean {
    return String(this.detalle?.encabezado.DOC_PRO ?? "").trim() === "S";
  }

  get suma(): number {
    return (this.detalle?.lineas || []).reduce((s, l) => s + Number(l.MON_TOT || 0), 0);
  }

  get unidades(): number {
    return (this.detalle?.lineas || []).reduce((s, l) => s + Number(l.CNT_MAX || 0), 0);
  }

  neto(l: ILineaPedidoDetalle): number {
    return netoLinea(l);
  }

  pdf(): void {
    if (this.detalle) abrirPdfPedido(this.detalle);
  }
}

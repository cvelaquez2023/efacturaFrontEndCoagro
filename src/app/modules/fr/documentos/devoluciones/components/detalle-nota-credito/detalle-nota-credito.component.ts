import { Component, Inject, OnInit } from "@angular/core";
import { MAT_DIALOG_DATA } from "@angular/material/dialog";
import {
  ESTADOS_NC,
  fechaLocal,
  ILineaNotaCredito,
  INotaCredito,
  totalNotaCredito,
} from "../../model/nota-credito-model-interface";
import { NotaCreditoApiService } from "../../service/nota-credito-api.service";

/** Detalle (solo lectura) de una nota de crédito: encabezado, líneas y totales. */
@Component({
  selector: "app-detalle-nota-credito",
  templateUrl: "./detalle-nota-credito.component.html",
  styleUrls: ["./detalle-nota-credito.component.scss"],
})
export class DetalleNotaCreditoComponent implements OnInit {
  constructor(
    @Inject(MAT_DIALOG_DATA) public data: INotaCredito,
    private _api: NotaCreditoApiService
  ) {}

  readonly columnas = ["articulo", "tipo", "cantidad", "precio", "descuento", "total", "lote"];
  readonly estados = ESTADOS_NC;
  readonly fecha = fechaLocal;

  /** Mientras carga el detalle se muestra el encabezado que ya venía del listado. */
  encabezado: INotaCredito = this.data;
  lineas: ILineaNotaCredito[] = [];
  cargando = true;
  error = "";

  ngOnInit(): void {
    this._api.detalle(this.data).subscribe((r) => {
      this.cargando = false;
      if (!r.success || !r.result) {
        this.error = r.errors?.join(", ") || "No se pudo consultar la nota de crédito";
        return;
      }
      this.encabezado = r.result.encabezado;
      this.lineas = r.result.lineas || [];
    });
  }

  get total(): number {
    return totalNotaCredito(this.encabezado);
  }

  /** Suma de precio × cantidad antes de descuentos. */
  get bruto(): number {
    return this.lineas.reduce((s, l) => s + Number(l.MON_TOT || 0), 0);
  }

  neto(l: ILineaNotaCredito): number {
    return Number(l.MON_TOT || 0) - Number(l.MON_DSC || 0);
  }

  /** Línea de "solo monto" (rebaja/corrección de precio): no hay devolución física de producto. */
  soloMonto(l: ILineaNotaCredito): boolean {
    return String(l.IND_DEV).trim() === "P";
  }
}

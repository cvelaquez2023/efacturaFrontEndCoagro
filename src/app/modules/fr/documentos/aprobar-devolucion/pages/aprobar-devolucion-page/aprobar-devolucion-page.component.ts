import { Component, OnDestroy, OnInit } from "@angular/core";
import { MatDialog } from "@angular/material/dialog";
import { PageEvent } from "@angular/material/paginator";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { Subscription } from "rxjs";
import { RutaApiService } from "../../../../rutas/rutas/service/ruta-api.service";
import { DetalleNotaCreditoComponent } from "../../../devoluciones/components/detalle-nota-credito/detalle-nota-credito.component";
import {
  ESTADOS_NC,
  fechaLocal,
  INotaCredito,
  totalNotaCredito,
} from "../../../devoluciones/model/nota-credito-model-interface";
import { NotaCreditoApiService } from "../../../devoluciones/service/nota-credito-api.service";

/**
 * Documentos → Aprobar Devolución. Antes mostraba datos de ejemplo fijos en el código; ahora lee las
 * devoluciones (notas de crédito) reales de la base: GET /fr/notaCredito (alFAC_ENC_DEV/DET_DEV),
 * con su estado (EST_DEV).
 *
 * El backend no tiene aprobación manual: la handheld envía la nota de crédito y queda registrada
 * como Activa (aprobada) al sincronizar. Por eso aquí no hay botón "Aprobar": se revisa el estado y
 * el detalle de cada devolución.
 */
@Component({
  selector: "app-aprobar-devolucion-page",
  templateUrl: "./aprobar-devolucion-page.component.html",
  styleUrls: ["./aprobar-devolucion-page.component.scss"],
})
export class AprobarDevolucionPageComponent implements OnInit, OnDestroy {
  constructor(
    private _api: NotaCreditoApiService,
    private _rutasApi: RutaApiService,
    private _dialog: MatDialog,
    private _snotify: SnotifyService
  ) {}

  readonly columnas = ["numero", "fecha", "ruta", "cliente", "referencia", "lineas", "total", "estado", "acciones"];
  readonly estados = ESTADOS_NC;
  readonly listaEstados = Object.entries(ESTADOS_NC).map(([codigo, nombre]) => ({ codigo, nombre }));
  readonly total = totalNotaCredito;
  readonly fecha = fechaLocal;

  ruta = "";
  estado = "";
  numero = "";

  rutas: { RUTA: string; DESCRIPCION: string }[] = [];
  notas: INotaCredito[] = [];
  cargando = false;
  totalRegistros = 0;
  page = 1;
  limit = 20;

  private _consulta?: Subscription;

  ngOnInit(): void {
    this._rutasApi.getRutas().subscribe((r) => {
      this.rutas = (r.result || [])
        .map((x) => ({ RUTA: String(x.RUTA).trim(), DESCRIPCION: x.DESCRIPCION }))
        .sort((a, b) => a.RUTA.localeCompare(b.RUTA));
    });
    this.consultar();
  }

  ngOnDestroy(): void {
    this._consulta?.unsubscribe();
  }

  buscar(): void {
    this.page = 1;
    this.consultar();
  }

  limpiar(): void {
    this.ruta = "";
    this.estado = "";
    this.numero = "";
    this.buscar();
  }

  onPagina(e: PageEvent): void {
    this.page = e.pageIndex + 1;
    this.limit = e.pageSize;
    this.consultar();
  }

  consultar(): void {
    this._consulta?.unsubscribe();
    this.cargando = true;
    this._consulta = this._api
      .listar({ ruta: this.ruta, estado: this.estado, notaCredito: this.numero }, this.page, this.limit)
      .subscribe((r) => {
        this.cargando = false;
        if (!r.success) {
          this.notas = [];
          this.totalRegistros = 0;
          this._snotify.error(r.errors?.join(", ") || "Error al consultar las devoluciones", {
            position: SnotifyPosition.rightTop,
          });
          return;
        }
        this.notas = r.result || [];
        this.totalRegistros = r.pagination?.total ?? this.notas.length;
      });
  }

  verDetalle(n: INotaCredito): void {
    this._dialog.open(DetalleNotaCreditoComponent, {
      width: "1000px",
      maxWidth: "96vw",
      data: n,
      autoFocus: false,
    });
  }

  nombreRuta(n: INotaCredito): string {
    return (
      n.RUTA_DESCRIPCION ||
      this.rutas.find((r) => r.RUTA === String(n.COD_ZON).trim())?.DESCRIPCION ||
      ""
    );
  }
}

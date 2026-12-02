import { Component, OnDestroy, OnInit } from "@angular/core";
import { FormBuilder } from "@angular/forms";
import { MatDialog } from "@angular/material/dialog";
import { PageEvent } from "@angular/material/paginator";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { Subscription } from "rxjs";
import { RutaApiService } from "../../../../rutas/rutas/service/ruta-api.service";
import { DetalleNotaCreditoComponent } from "../../components/detalle-nota-credito/detalle-nota-credito.component";
import {
  ESTADOS_NC,
  fechaLocal,
  IFiltroNotaCredito,
  INotaCredito,
  totalNotaCredito,
} from "../../model/nota-credito-model-interface";
import { NotaCreditoApiService } from "../../service/nota-credito-api.service";
import { abrirPdfNotaCredito } from "../../pdf-nota-credito";

/** Primer día del mes actual y hoy: rango con que abre la pantalla (igual que Cobros). */
const rangoMesActual = (): { desde: Date; hasta: Date } => {
  const hoy = new Date();
  return { desde: new Date(hoy.getFullYear(), hoy.getMonth(), 1), hasta: new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) };
};

/**
 * Documentos → Devoluciones: notas de crédito que emiten las handhelds (GET /fr/notaCredito).
 * Abre filtrada del día 1 del mes a hoy. Cada nota se puede imprimir (PDF armado en la web) y
 * aprobar (cuando el backend tenga el endpoint: NotaCreditoApiService.APROBACION_DISPONIBLE).
 */
@Component({
  selector: "app-devoluciones-page",
  templateUrl: "./devoluciones-page.component.html",
  styleUrls: ["./devoluciones-page.component.scss"],
})
export class DevolucionesPageComponent implements OnInit, OnDestroy {
  constructor(
    private _api: NotaCreditoApiService,
    private _rutasApi: RutaApiService,
    private _dialog: MatDialog,
    private _snotify: SnotifyService,
    private _fb: FormBuilder
  ) {}

  readonly columnas = [
    "numero",
    "fecha",
    "ruta",
    "cliente",
    "motivo",
    "referencia",
    "lineas",
    "subtotal",
    "iva",
    "total",
    "estado",
    "aprobacion",
    "acciones",
  ];
  readonly estados = ESTADOS_NC;
  readonly total = totalNotaCredito;
  readonly fecha = fechaLocal;
  readonly aprobacionDisponible = NotaCreditoApiService.APROBACION_DISPONIBLE;
  /** NUM_DEV de la nota que se está imprimiendo o aprobando. */
  ocupada = "";

  filtros = this._fb.group({
    ruta: [""],
    notaCredito: [""],
    referencia: [""],
    desde: [rangoMesActual().desde as Date | null],
    hasta: [rangoMesActual().hasta as Date | null],
  });
  /** Cliente elegido en el buscador del ERP (código). */
  cliente = "";
  textoCliente = "";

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

  elegirCliente(item: { codigo: string; nombre: string } | null): void {
    this.cliente = item?.codigo ?? "";
    this.textoCliente = item ? `${item.codigo} - ${item.nombre}` : "";
  }

  buscar(): void {
    const { desde, hasta } = this.filtros.value;
    if (desde && hasta && desde > hasta) {
      this._snotify.warning("La fecha Desde no puede ser mayor que Hasta", {
        position: SnotifyPosition.rightTop,
      });
      return;
    }
    this.page = 1;
    this.consultar();
  }

  limpiar(): void {
    this.filtros.reset({ ruta: "", notaCredito: "", referencia: "", ...rangoMesActual() });
    this.elegirCliente(null);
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
    this._consulta = this._api.listar(this._filtro(), this.page, this.limit).subscribe((r) => {
      this.cargando = false;
      if (!r.success) {
        this.notas = [];
        this.totalRegistros = 0;
        this._snotify.error(r.errors?.join(", ") || "Error al consultar", {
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

  /** PDF de la nota de crédito (encabezado + líneas), para imprimir. */
  imprimir(n: INotaCredito): void {
    const ventana = window.open("", "_blank");
    this.ocupada = n.NUM_DEV;
    this._api.detalle(n).subscribe((r) => {
      this.ocupada = "";
      if (!r.success || !r.result) {
        ventana?.close();
        this._snotify.error(r.errors?.join(", ") || "No se pudo consultar la nota de crédito", { position: SnotifyPosition.rightTop });
        return;
      }
      abrirPdfNotaCredito(r.result, this.nombreRuta(n), ventana);
    });
  }

  aprobada(n: INotaCredito): boolean {
    return String(n.APROBADO ?? "").trim() === "S";
  }

  aprobar(n: INotaCredito): void {
    if (!this.aprobacionDisponible || this.aprobada(n)) return;
    this._snotify.confirm(`¿Aprobar la nota de crédito ${n.NUM_DEV} de ${n.CLIENTE_NOMBRE || n.COD_CLT}? El vendedor verá el cambio al sincronizar.`, {
      position: SnotifyPosition.rightTop,
      timeout: 0,
      closeOnClick: false,
      buttons: [
        {
          text: "SI, APROBAR",
          bold: true,
          action: (toast) => {
            this._snotify.remove(toast.id);
            this.ocupada = n.NUM_DEV;
            this._api.aprobar(n).subscribe({
              next: (r) => {
                this.ocupada = "";
                if (!r.success) {
                  this._snotify.error(r.errors?.join(", ") || "No se pudo aprobar", { position: SnotifyPosition.rightTop });
                  return;
                }
                this._snotify.success(`Nota de crédito ${n.NUM_DEV} aprobada`, { position: SnotifyPosition.rightTop });
                this.consultar();
              },
              error: () => {
                this.ocupada = "";
                this._snotify.error("No se pudo aprobar la nota de crédito", { position: SnotifyPosition.rightTop });
              },
            });
          },
        },
        { text: "CANCELAR", action: (toast) => this._snotify.remove(toast.id) },
      ],
    });
  }

  nombreRuta(n: INotaCredito): string {
    return (
      n.RUTA_DESCRIPCION ||
      this.rutas.find((r) => r.RUTA === String(n.COD_ZON).trim())?.DESCRIPCION ||
      ""
    );
  }

  private _filtro(): IFiltroNotaCredito {
    const v = this.filtros.value;
    return {
      ruta: v.ruta || "",
      cliente: this.cliente,
      notaCredito: v.notaCredito || "",
      referencia: v.referencia || "",
      desde: this._ymd(v.desde),
      hasta: this._ymd(v.hasta),
    };
  }

  private _ymd(d: Date | null | undefined): string {
    if (!d) return "";
    const p = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
}

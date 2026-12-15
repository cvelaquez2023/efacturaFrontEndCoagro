import { Component, OnDestroy, OnInit } from "@angular/core";
import { MatDialog } from "@angular/material/dialog";
import { PageEvent } from "@angular/material/paginator";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { Subject, Subscription } from "rxjs";
import { debounceTime, distinctUntilChanged, finalize } from "rxjs/operators";
import { ReportesFrApiService } from "../../../../reportes/shared/reportes-fr-api.service";
import { CatalogosComercialesService } from "../../../condiciones-comerciales-shared/catalogos-comerciales.service";
import { ClientesPotencialesApiService } from "../../clientes-potenciales-api.service";
import { IClientePotencial, IFiltroClientePotencial, nombreDia, valor } from "../../clientes-potenciales.model";
import { PotencialDetalleDialogComponent, IResultadoDetalle } from "../../components/potencial-detalle-dialog/potencial-detalle-dialog.component";
import { ConvertirPotencialDialogComponent, IResultadoConversion } from "../../components/convertir-potencial-dialog/convertir-potencial-dialog.component";
import { avisarConversion, confirmarRechazo } from "../../acciones-potencial";

/**
 * FR → Clientes potenciales: clientes provisionales que registran los vendedores desde la app.
 * Facturación los revisa y los convierte (indicando el código real creado en Softland) o los rechaza.
 */
@Component({
  selector: "app-clientes-potenciales-page",
  templateUrl: "./clientes-potenciales-page.component.html",
  styleUrls: ["./clientes-potenciales-page.component.scss"],
})
export class ClientesPotencialesPageComponent implements OnInit, OnDestroy {
  readonly valor = valor;
  readonly nombreDia = nombreDia;

  filtro: IFiltroClientePotencial = { q: "", ruta: null };
  rutas: string[] = [];
  filas: IClientePotencial[] = [];
  total = 0;
  page = 1;
  limit = 20;
  cargando = false;
  /** Código del potencial que se está rechazando (deshabilita sus botones). */
  rechazando: string | null = null;

  private _busqueda$ = new Subject<string>();
  private _sub?: Subscription;

  constructor(
    private _api: ClientesPotencialesApiService,
    private _reportes: ReportesFrApiService,
    private _catalogos: CatalogosComercialesService,
    private _dialog: MatDialog,
    private _snotify: SnotifyService
  ) {}

  ngOnInit(): void {
    this._sub = this._busqueda$.pipe(debounceTime(400), distinctUntilChanged()).subscribe(() => this.buscar());
    this._reportes.getRutasAsignadas().subscribe({
      next: (lista) => (this.rutas = [...new Set(lista.map((r) => String(r.RUTA).trim()).filter(Boolean))].sort()),
      error: () => undefined,
    });
    this._catalogos.getTiposCliente().subscribe(); // precarga el catálogo para el detalle
    this.cargar();
  }

  ngOnDestroy(): void {
    this._sub?.unsubscribe();
  }

  escribio(texto: string): void {
    this._busqueda$.next(texto.trim());
  }

  buscar(): void {
    this.page = 1;
    this.cargar();
  }

  limpiar(): void {
    this.filtro = { q: "", ruta: null };
    this._busqueda$.next("");
    this.buscar();
  }

  cargar(): void {
    this.cargando = true;
    this._api
      .lista(this.filtro, this.page, this.limit)
      .pipe(finalize(() => (this.cargando = false)))
      .subscribe({
        next: (r) => {
          if (!r.success) return this._error((r.errors || []).join(". ") || "No se pudieron consultar los clientes potenciales");
          this.filas = r.result || [];
          this.total = r.pagination?.total ?? this.filas.length;
          // Si la página quedó vacía (p. ej. se convirtió la última fila), se vuelve a la anterior.
          if (!this.filas.length && this.page > 1) {
            this.page = Math.max(1, r.pagination?.totalPages || this.page - 1);
            this.cargar();
          }
        },
        error: () => this._error("No se pudieron consultar los clientes potenciales"),
      });
  }

  pagina(e: PageEvent): void {
    this.page = e.pageIndex + 1;
    this.limit = e.pageSize;
    this.cargar();
  }

  nombre(p: IClientePotencial): string {
    return String(p.NOM_CLT || p.RAZONSOCIAL || p.ALIAS || "").trim() || "—";
  }

  verDetalle(p: IClientePotencial): void {
    this._dialog
      .open(PotencialDetalleDialogComponent, { width: "980px", maxWidth: "96vw", data: { potencial: p }, autoFocus: false })
      .afterClosed()
      .subscribe((r?: IResultadoDetalle) => {
        if (r?.accion === "convertido") this._quitar(p.COD_CLT, r.conversion);
        else if (r) this._quitar(p.COD_CLT);
      });
  }

  convertir(p: IClientePotencial): void {
    this._dialog
      .open(ConvertirPotencialDialogComponent, { width: "640px", maxWidth: "96vw", data: { potencial: p }, disableClose: true, autoFocus: false })
      .afterClosed()
      .subscribe((r?: IResultadoConversion) => {
        if (r) this._quitar(p.COD_CLT, r);
      });
  }

  rechazar(p: IClientePotencial): void {
    confirmarRechazo(this._snotify, this._api, p, {
      inicio: () => (this.rechazando = p.COD_CLT),
      fin: () => (this.rechazando = null),
      listo: () => this._quitar(p.COD_CLT),
      noExiste: () => this._quitar(p.COD_CLT),
    });
  }

  /** Quita la fila, muestra el resumen si fue conversión y vuelve a pedir la página actual. */
  private _quitar(codClt: string, conversion?: IResultadoConversion): void {
    this.filas = this.filas.filter((f) => f.COD_CLT !== codClt);
    this.total = Math.max(0, this.total - 1);
    if (conversion && "result" in conversion) avisarConversion(this._snotify, conversion.result, conversion.aviso);
    this.cargar();
  }

  private _error(m: string): void {
    this._snotify.error(m, { position: SnotifyPosition.rightTop, timeout: 8000 });
  }
}

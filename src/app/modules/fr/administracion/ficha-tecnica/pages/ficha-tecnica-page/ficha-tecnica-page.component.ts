import { Component, OnDestroy, OnInit } from "@angular/core";
import { MatDialog } from "@angular/material/dialog";
import { PageEvent } from "@angular/material/paginator";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { Subject, Subscription } from "rxjs";
import { debounceTime, distinctUntilChanged } from "rxjs/operators";
import { FichaTecnicaApiService } from "../../ficha-tecnica-api.service";
import { IFichaArticulo, tamanoLegible } from "../../ficha-tecnica.model";
import {
  ISubirFichaData,
  SubirFichaDialogComponent,
} from "../../components/subir-ficha-dialog/subir-ficha-dialog.component";

/** FR → Administración → Ficha Técnica: PDF por artículo que la handheld muestra al vendedor. */
@Component({
  selector: "app-ficha-tecnica-page",
  templateUrl: "./ficha-tecnica-page.component.html",
  styleUrls: ["./ficha-tecnica-page.component.scss"],
})
export class FichaTecnicaPageComponent implements OnInit, OnDestroy {
  constructor(
    private _api: FichaTecnicaApiService,
    private _dialog: MatDialog,
    private _snotify: SnotifyService
  ) {}

  readonly columnas = ["articulo", "descripcion", "tamano", "fecha", "acciones"];
  readonly tamano = tamanoLegible;
  fichas: IFichaArticulo[] = [];
  total = 0;
  page = 1;
  limit = 20;
  q = "";
  cargando = false;
  /** Artículo cuyo PDF se está abriendo o descargando (para deshabilitar sus botones). */
  ocupado: string | null = null;
  private _busqueda$ = new Subject<string>();
  private _sub?: Subscription;

  ngOnInit(): void {
    this._sub = this._busqueda$.pipe(debounceTime(350), distinctUntilChanged()).subscribe((q) => {
      this.q = q;
      this.page = 1;
      this.cargar();
    });
    this.cargar();
  }

  ngOnDestroy(): void {
    this._sub?.unsubscribe();
  }

  onBuscar(evento: Event): void {
    this._busqueda$.next((evento.target as HTMLInputElement).value.trim());
  }

  onPagina(e: PageEvent): void {
    this.page = e.pageIndex + 1;
    this.limit = e.pageSize;
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    this._api.listar(this.q, this.page, this.limit).subscribe({
      next: (r) => {
        this.cargando = false;
        if (!r.success) {
          this._error((r.errors || []).join(". ") || "No se pudieron consultar las fichas técnicas");
          return;
        }
        this.fichas = r.result || [];
        this.total = r.pagination?.total ?? this.fichas.length;
      },
      error: () => {
        this.cargando = false;
        this._error("No se pudieron consultar las fichas técnicas");
      },
    });
  }

  subir(ficha?: IFichaArticulo): void {
    const data: ISubirFichaData = ficha
      ? { articulo: { codigo: ficha.ARTICULO, nombre: ficha.DESCRIPCION || "" } }
      : {};
    this._dialog
      .open(SubirFichaDialogComponent, { width: "560px", maxWidth: "96vw", data, autoFocus: false })
      .afterClosed()
      .subscribe((r) => {
        if (r) this.cargar();
      });
  }

  /** Abre el PDF en otra pestaña o lo descarga. El endpoint pide sesión: se baja como Blob. */
  abrir(ficha: IFichaArticulo, descargar = false): void {
    // La pestaña se abre antes de la petición para que el navegador no la bloquee.
    const ventana = descargar ? null : window.open("", "_blank");
    this.ocupado = ficha.ARTICULO;
    this._api.pdf(ficha.ARTICULO, descargar).subscribe({
      next: async (blob) => {
        this.ocupado = null;
        if (blob.type.includes("json")) {
          ventana?.close();
          try {
            const r = JSON.parse(await blob.text()) as { errors?: string[] };
            this._error((r.errors || []).join(", ") || "No se pudo abrir la ficha técnica");
          } catch {
            this._error("No se pudo abrir la ficha técnica");
          }
          return;
        }
        const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        if (descargar) {
          const a = document.createElement("a");
          a.href = url;
          a.download = `ficha_${ficha.ARTICULO.replace(/[^\w.-]/g, "_")}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
        } else if (ventana) {
          ventana.location.href = url;
        } else {
          window.open(url, "_blank");
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      },
      error: () => {
        this.ocupado = null;
        ventana?.close();
        this._error("No se pudo abrir la ficha técnica");
      },
    });
  }

  eliminar(ficha: IFichaArticulo): void {
    this._snotify.confirm(`¿Eliminar la ficha técnica de ${ficha.ARTICULO}? La handheld dejará de mostrarla.`, {
      position: SnotifyPosition.rightTop,
      timeout: 0,
      buttons: [
        {
          text: "Eliminar",
          bold: true,
          action: (toast) => {
            this._snotify.remove(toast.id);
            this._api.eliminar(ficha.ARTICULO).subscribe({
              next: (r) => {
                if (!r.success) {
                  this._error((r.errors || []).join(". ") || "No se pudo eliminar la ficha técnica");
                  return;
                }
                this._snotify.success(`Ficha técnica de ${ficha.ARTICULO} eliminada`, {
                  position: SnotifyPosition.rightTop,
                });
                if (this.fichas.length === 1 && this.page > 1) this.page--;
                this.cargar();
              },
              error: () => this._error("No se pudo eliminar la ficha técnica"),
            });
          },
        },
        { text: "Cancelar", action: (toast) => this._snotify.remove(toast.id) },
      ],
    });
  }

  private _error(texto: string): void {
    this._snotify.error(texto, { position: SnotifyPosition.rightTop });
  }
}

import { Component, Inject, OnDestroy, OnInit } from "@angular/core";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { MatAutocompleteSelectedEvent } from "@angular/material/autocomplete";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { of, Subject, Subscription } from "rxjs";
import { catchError, debounceTime, distinctUntilChanged, finalize, map, switchMap, tap } from "rxjs/operators";
import { ClientesPotencialesApiService } from "../../clientes-potenciales-api.service";
import { IClienteErpBusqueda, IClientePotencial, IConversionPotencial } from "../../clientes-potenciales.model";
import { potencialYaNoExiste } from "../../acciones-potencial";

/** Conversión hecha (con `aviso` si la carga a la app falló) o el potencial ya no existía. */
export type IResultadoConversion = { result: IConversionPotencial; aviso?: string } | { noExiste: true };

/**
 * Convertir un potencial en el cliente real que facturación creó en Softland:
 * buscador de clientes activos del ERP (arranca con el nombre del potencial) o código escrito a mano.
 * PUT /fr/clientePotencial/:codClt/convertir tarda 15–30 s (hace la carga a la app).
 */
@Component({
  selector: "app-convertir-potencial-dialog",
  templateUrl: "./convertir-potencial-dialog.component.html",
  styleUrls: ["./convertir-potencial-dialog.component.scss"],
})
export class ConvertirPotencialDialogComponent implements OnInit, OnDestroy {
  p: IClientePotencial;
  texto = "";
  codigo = "";
  /** Nombre del cliente elegido en el buscador (se borra si cambian el código a mano). */
  elegido: IClienteErpBusqueda | null = null;
  opciones: IClienteErpBusqueda[] = [];
  buscando = false;
  sinResultados = false;
  convirtiendo = false;

  private _texto$ = new Subject<string>();
  private _sub?: Subscription;

  constructor(
    @Inject(MAT_DIALOG_DATA) data: { potencial: IClientePotencial },
    private _ref: MatDialogRef<ConvertirPotencialDialogComponent, IResultadoConversion>,
    private _api: ClientesPotencialesApiService,
    private _snotify: SnotifyService
  ) {
    this.p = data.potencial;
  }

  ngOnInit(): void {
    this._sub = this._texto$
      .pipe(
        map((t) => t.trim()),
        debounceTime(350),
        distinctUntilChanged(),
        tap(() => (this.sinResultados = false)),
        switchMap((t) => {
          if (t.length < 2) return of([] as IClienteErpBusqueda[]);
          this.buscando = true;
          return this._api.buscarClienteErp(t).pipe(
            map((r) => (r.success ? r.result || [] : [])),
            catchError(() => of([] as IClienteErpBusqueda[])),
            finalize(() => (this.buscando = false))
          );
        })
      )
      .subscribe((lista) => {
        this.opciones = lista;
        this.sinResultados = !lista.length && this.texto.trim().length >= 2;
      });
    // Arranca buscando con el nombre del potencial ya escrito.
    this.texto = String(this.p.NOM_CLT || this.p.RAZONSOCIAL || this.p.ALIAS || "").trim();
    this._texto$.next(this.texto);
  }

  ngOnDestroy(): void {
    this._sub?.unsubscribe();
  }

  get nombrePotencial(): string {
    return String(this.p.NOM_CLT || this.p.RAZONSOCIAL || this.p.ALIAS || "").trim() || this.p.COD_CLT;
  }

  escribio(t: string): void {
    this._texto$.next(t || "");
  }

  mostrar = (o: IClienteErpBusqueda | string | null): string =>
    !o ? "" : typeof o === "string" ? o : `${String(o.CLIENTE).trim()} – ${String(o.NOMBRE ?? "").trim()}`;

  elegir(e: MatAutocompleteSelectedEvent): void {
    const o = e.option.value as IClienteErpBusqueda;
    this.elegido = o;
    this.codigo = String(o.CLIENTE).trim();
    this.texto = this.mostrar(o);
  }

  cambioCodigo(): void {
    if (this.elegido && String(this.elegido.CLIENTE).trim() !== this.codigo.trim()) this.elegido = null;
  }

  convertir(): void {
    const cliente = this.codigo.trim();
    if (!cliente || this.convirtiendo) return;
    this.convirtiendo = true;
    this._ref.disableClose = true;
    this._api
      .convertir(this.p.COD_CLT, cliente)
      .pipe(finalize(() => (this.convirtiendo = false)))
      .subscribe({
        next: (r) => {
          if (!r.success) {
            this._snotify.error((r.errors || []).join(". ") || "No se pudo convertir el cliente potencial", {
              position: SnotifyPosition.rightTop,
              timeout: 12000,
            });
            if (potencialYaNoExiste(r.errors)) this._ref.close({ noExiste: true });
            return;
          }
          this._ref.close({ result: r.result, aviso: r.aviso });
        },
        error: () =>
          this._snotify.error(
            "No hubo respuesta del servidor al convertir. Revise la lista antes de reintentar: la conversión pudo haberse completado.",
            { position: SnotifyPosition.rightTop, timeout: 12000 }
          ),
      });
  }

  cancelar(): void {
    if (!this.convirtiendo) this._ref.close();
  }
}

import { Component, Inject } from "@angular/core";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { SnotifyPosition, SnotifyService } from "ng-snotify";
import {
  IArticuloBusqueda,
  ICodigoNombre,
} from "../../../condiciones-comerciales-shared/condiciones-comerciales.model";
import { FichaTecnicaApiService } from "../../ficha-tecnica-api.service";
import { IResultadoSubida, MAX_MB_FICHA, tamanoLegible } from "../../ficha-tecnica.model";

export interface ISubirFichaData {
  /** Reemplazar la ficha de un artículo ya elegido (no se puede cambiar el artículo). */
  articulo?: { codigo: string; nombre: string };
}

/** Diálogo "Subir ficha técnica": elegir artículo del ERP + PDF (máx. 10 MB). */
@Component({
  selector: "app-subir-ficha-dialog",
  templateUrl: "./subir-ficha-dialog.component.html",
  styleUrls: ["./subir-ficha-dialog.component.scss"],
})
export class SubirFichaDialogComponent {
  constructor(
    @Inject(MAT_DIALOG_DATA) public data: ISubirFichaData,
    private _ref: MatDialogRef<SubirFichaDialogComponent, IResultadoSubida | undefined>,
    private _api: FichaTecnicaApiService,
    private _snotify: SnotifyService
  ) {
    if (data?.articulo) this.articulo = data.articulo;
  }

  readonly maxMb = MAX_MB_FICHA;
  readonly tamano = tamanoLegible;
  articulo: { codigo: string; nombre: string } | null = null;
  archivo: File | null = null;
  errorArchivo = "";
  arrastrando = false;
  subiendo = false;

  /** El artículo elegido ya tiene ficha (se consulta al backend al elegirlo). */
  reemplaza = false;

  get textoArticulo(): string {
    return this.articulo ? `${this.articulo.codigo} - ${this.articulo.nombre}` : "";
  }

  elegirArticulo(item: IArticuloBusqueda | ICodigoNombre | null): void {
    this.articulo = item ? { codigo: item.codigo, nombre: String(item.nombre ?? "").trim() } : null;
    this.reemplaza = false;
    const codigo = this.articulo?.codigo;
    if (!codigo) return;
    this._api.listar(codigo, 1, 50).subscribe({
      next: (r) => {
        if (this.articulo?.codigo !== codigo) return;
        this.reemplaza = !!r.success && (r.result || []).some((f) => f.ARTICULO.toUpperCase() === codigo.toUpperCase());
      },
      error: () => undefined,
    });
  }

  alElegirArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    this._tomar(input.files?.[0] ?? null);
    input.value = "";
  }

  alSoltar(evento: DragEvent): void {
    evento.preventDefault();
    this.arrastrando = false;
    this._tomar(evento.dataTransfer?.files?.[0] ?? null);
  }

  alArrastrar(evento: DragEvent, encima: boolean): void {
    evento.preventDefault();
    this.arrastrando = encima;
  }

  quitarArchivo(): void {
    this.archivo = null;
    this.errorArchivo = "";
  }

  /** Mismas reglas que el backend: solo .pdf y hasta 10 MB (el contenido %PDF lo revisa el backend). */
  private _tomar(archivo: File | null): void {
    this.errorArchivo = "";
    if (!archivo) return;
    if (!/\.pdf$/i.test(archivo.name)) {
      this.archivo = null;
      this.errorArchivo = "Solo se aceptan archivos PDF.";
      return;
    }
    if (archivo.size > MAX_MB_FICHA * 1024 * 1024) {
      this.archivo = null;
      this.errorArchivo = `El archivo pesa ${tamanoLegible(archivo.size)}; el máximo es ${MAX_MB_FICHA} MB.`;
      return;
    }
    this.archivo = archivo;
  }

  subir(): void {
    if (!this.articulo || !this.archivo || this.subiendo) return;
    this.subiendo = true;
    this._api.subir(this.articulo.codigo, this.archivo).subscribe((r) => {
      this.subiendo = false;
      if (!r.success) {
        this._snotify.error((r.errors || []).join(". ") || "No se pudo subir la ficha técnica", {
          position: SnotifyPosition.rightTop,
        });
        return;
      }
      this._snotify.success(
        r.result.reemplazo
          ? `Ficha técnica de ${r.result.ARTICULO} reemplazada`
          : `Ficha técnica de ${r.result.ARTICULO} subida`,
        { position: SnotifyPosition.rightTop }
      );
      this._ref.close(r.result);
    });
  }

  cerrar(): void {
    this._ref.close();
  }
}

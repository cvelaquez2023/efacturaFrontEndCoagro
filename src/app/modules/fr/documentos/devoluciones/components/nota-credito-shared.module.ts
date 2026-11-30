import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { DetalleNotaCreditoComponent } from "./detalle-nota-credito/detalle-nota-credito.component";

/** Detalle de nota de crédito (diálogo) compartido por Devoluciones y Aprobar Devolución. */
@NgModule({
  declarations: [DetalleNotaCreditoComponent],
  imports: [CommonModule, AngularMaterialModule],
  exports: [DetalleNotaCreditoComponent],
})
export class NotaCreditoSharedModule {}

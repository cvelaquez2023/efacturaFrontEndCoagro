import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { AngularMaterialModule } from "@app/angular-material-modulo";

import { AprobarDevolucionRoutingModule } from "./aprobar-devolucion-routing.module";
import { AprobarDevolucionPageComponent } from "./pages/aprobar-devolucion-page/aprobar-devolucion-page.component";
import { NotaCreditoSharedModule } from "../devoluciones/components/nota-credito-shared.module";

/** Documentos → Aprobar Devolución: estado de las devoluciones reales (GET /fr/notaCredito). */
@NgModule({
  declarations: [AprobarDevolucionPageComponent],
  imports: [
    CommonModule,
    AprobarDevolucionRoutingModule,
    FormsModule,
    AngularMaterialModule,
    NotaCreditoSharedModule,
  ],
})
export class AprobarDevolucionModule {}

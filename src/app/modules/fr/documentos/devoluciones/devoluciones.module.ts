import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { MatNativeDateModule, MAT_DATE_LOCALE } from "@angular/material/core";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { CondicionesComercialesSharedModule } from "../../administracion/condiciones-comerciales-shared/condiciones-comerciales-shared.module";

import { DevolucionesRoutingModule } from "./devoluciones-routing.module";
import { DevolucionesPageComponent } from "./pages/devoluciones-page/devoluciones-page.component";
import { DetalleNotaCreditoComponent } from "./components/detalle-nota-credito/detalle-nota-credito.component";

/** Documentos → Devoluciones: consulta de notas de crédito de las handhelds (GET /fr/notaCredito). */
@NgModule({
  declarations: [DevolucionesPageComponent, DetalleNotaCreditoComponent],
  imports: [
    CommonModule,
    DevolucionesRoutingModule,
    FormsModule,
    ReactiveFormsModule,
    AngularMaterialModule,
    MatNativeDateModule,
    CondicionesComercialesSharedModule,
  ],
  providers: [{ provide: MAT_DATE_LOCALE, useValue: "es-SV" }],
})
export class DevolucionesModule {}

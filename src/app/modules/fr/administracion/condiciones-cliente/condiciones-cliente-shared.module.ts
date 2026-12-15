import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { MatProgressBarModule } from "@angular/material/progress-bar";
import { MetasSharedModule } from "@app/modules/metas/metas-shared/metas-shared.module";
import { CondicionesComercialesSharedModule } from "../condiciones-comerciales-shared/condiciones-comerciales-shared.module";
import { CondicionesClientePageComponent } from "./pages/condiciones-cliente-page/condiciones-cliente-page.component";
import { ImportarCondicionesComponent } from "./pages/importar-condiciones/importar-condiciones.component";

/**
 * Pantalla de Condiciones Especiales por Cliente sin rutas: la usa la pestaña "Condiciones especiales
 * por cliente" de Ofertas y Descuentos → Bonificaciones y Descuentos.
 */
@NgModule({
  declarations: [CondicionesClientePageComponent, ImportarCondicionesComponent],
  imports: [CommonModule, FormsModule, ReactiveFormsModule, AngularMaterialModule, CondicionesComercialesSharedModule, MatProgressBarModule, MetasSharedModule],
  exports: [CondicionesClientePageComponent],
})
export class CondicionesClienteSharedModule {}

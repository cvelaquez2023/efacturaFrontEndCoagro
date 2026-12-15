import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { RouterModule, Routes } from "@angular/router";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { MatProgressBarModule } from "@angular/material/progress-bar";
import { AuthGuard } from "@app/guards/auth.guard";
import { CondicionesComercialesSharedModule } from "../condiciones-comerciales-shared/condiciones-comerciales-shared.module";
import { MetasSharedModule } from "@app/modules/metas/metas-shared/metas-shared.module";
import { BonificacionesDescuentosPageComponent } from "./pages/bonificaciones-descuentos-page/bonificaciones-descuentos-page.component";
import { TablaBonDescComponent } from "./components/tabla-bon-desc/tabla-bon-desc.component";
import { TablaLineaNegocioComponent } from "./components/tabla-linea-negocio/tabla-linea-negocio.component";
import { BonDescDialogComponent } from "./components/bon-desc-dialog/bon-desc-dialog.component";
import { CondicionesClienteSharedModule } from "../condiciones-cliente/condiciones-cliente-shared.module";

const routes: Routes = [{ path: "", component: BonificacionesDescuentosPageComponent, canActivate: [AuthGuard] }];

/** FR → Ofertas y Descuentos → Bonificaciones y Descuentos (DESCUENTO_/BONIFICACION_ CLIART y NIVEL + condiciones por cliente). */
@NgModule({
  declarations: [TablaLineaNegocioComponent, BonificacionesDescuentosPageComponent, TablaBonDescComponent, BonDescDialogComponent],
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterModule.forChild(routes),
    AngularMaterialModule,
    CondicionesComercialesSharedModule,
    MetasSharedModule,
    MatProgressBarModule,
    CondicionesClienteSharedModule,
  ],
})
export class BonificacionesDescuentosModule {}

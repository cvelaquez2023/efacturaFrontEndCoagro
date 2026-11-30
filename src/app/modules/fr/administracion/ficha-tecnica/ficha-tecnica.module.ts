import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { RouterModule, Routes } from "@angular/router";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { AuthGuard } from "@app/guards/auth.guard";
import { CondicionesComercialesSharedModule } from "../condiciones-comerciales-shared/condiciones-comerciales-shared.module";
import { FichaTecnicaPageComponent } from "./pages/ficha-tecnica-page/ficha-tecnica-page.component";
import { SubirFichaDialogComponent } from "./components/subir-ficha-dialog/subir-ficha-dialog.component";

const routes: Routes = [{ path: "", component: FichaTecnicaPageComponent, canActivate: [AuthGuard] }];

/** FR → Administración → Ficha Técnica (PDF por artículo en /fr/fichaArticulo). */
@NgModule({
  declarations: [FichaTecnicaPageComponent, SubirFichaDialogComponent],
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterModule.forChild(routes),
    AngularMaterialModule,
    CondicionesComercialesSharedModule,
  ],
})
export class FichaTecnicaModule {}

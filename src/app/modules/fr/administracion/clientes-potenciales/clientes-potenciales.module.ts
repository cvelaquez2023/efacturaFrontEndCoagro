import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { RouterModule, Routes } from "@angular/router";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { AuthGuard } from "@app/guards/auth.guard";
import { ClientesPotencialesPageComponent } from "./pages/clientes-potenciales-page/clientes-potenciales-page.component";
import { PotencialDetalleDialogComponent } from "./components/potencial-detalle-dialog/potencial-detalle-dialog.component";
import { ConvertirPotencialDialogComponent } from "./components/convertir-potencial-dialog/convertir-potencial-dialog.component";

const routes: Routes = [{ path: "", component: ClientesPotencialesPageComponent, canActivate: [AuthGuard] }];

/** FR → Clientes potenciales: revisión, conversión y rechazo de clientes provisionales de la app (/fr/clientePotencial). */
@NgModule({
  declarations: [ClientesPotencialesPageComponent, PotencialDetalleDialogComponent, ConvertirPotencialDialogComponent],
  imports: [CommonModule, FormsModule, RouterModule.forChild(routes), AngularMaterialModule],
})
export class ClientesPotencialesModule {}

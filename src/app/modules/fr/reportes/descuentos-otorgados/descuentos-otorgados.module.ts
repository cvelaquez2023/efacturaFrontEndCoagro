import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { RouterModule, Routes } from "@angular/router";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { AuthGuard } from "@app/guards/auth.guard";
import { DescuentosOtorgadosPageComponent } from "./pages/descuentos-otorgados-page/descuentos-otorgados-page.component";

const routes: Routes = [{ path: "", component: DescuentosOtorgadosPageComponent, canActivate: [AuthGuard] }];

/** FR → Reportes → Descuentos por Línea / Proveedor (pedidos y clientes con descuento). */
@NgModule({
  declarations: [DescuentosOtorgadosPageComponent],
  imports: [CommonModule, FormsModule, RouterModule.forChild(routes), AngularMaterialModule],
})
export class DescuentosOtorgadosModule {}

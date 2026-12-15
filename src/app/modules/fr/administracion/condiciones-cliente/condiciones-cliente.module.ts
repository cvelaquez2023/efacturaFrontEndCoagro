import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";
import { PATHS_FR_PAGES } from "@app/config/path-page-fr";

/**
 * Condiciones Especiales por Cliente ahora es una pestaña de Ofertas y Descuentos → Bonificaciones y
 * Descuentos (CondicionesClienteSharedModule). Esta ruta queda solo para que los enlaces viejos sigan
 * funcionando: redirige a esa pestaña.
 */
const routes: Routes = [
  {
    path: "",
    pathMatch: "full",
    redirectTo: `${PATHS_FR_PAGES.bonificacionesDescuentos.withSlash}?tab=condiciones`,
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
})
export class CondicionesClienteModule {}

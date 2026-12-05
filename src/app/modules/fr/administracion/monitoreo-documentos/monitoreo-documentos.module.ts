import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { AngularMaterialModule } from "@app/angular-material-modulo";
import { RutasSharedModule } from "../../rutas/shared/rutas-shared.module";

import { MonitoreoDocumentosRoutingModule } from "./monitoreo-documentos-routing.module";
import { MonitoreoDocumentosPageComponent } from "./pages/monitoreo-documentos-page/monitoreo-documentos-page.component";
import { PedidoDetalleDialogComponent } from "./components/pedido-detalle-dialog/pedido-detalle-dialog.component";

@NgModule({
  declarations: [MonitoreoDocumentosPageComponent, PedidoDetalleDialogComponent],
  imports: [
    CommonModule,
    MonitoreoDocumentosRoutingModule,
    FormsModule,
    ReactiveFormsModule,
    AngularMaterialModule,
    RutasSharedModule,
  ],
})
export class MonitoreoDocumentosModule {}

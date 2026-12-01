/* eslint-disable @typescript-eslint/no-explicit-any */
import { SessionStorageService } from "./../../../services/local/storage/storage.service";
import { Router } from "@angular/router";
import { ChanelHeaderService } from "./../../../services/local/chanel-header.service";
import { Component, OnInit } from "@angular/core";

@Component({
  selector: "app-sidebar",
  templateUrl: "./sidebar.component.html",
  styleUrls: ["./sidebar.component.scss"],
})
export class SidebarComponent implements OnInit {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  datoUsuario!: any;
  constructor(
    private _chanelHeaderService: ChanelHeaderService,
    private _router: Router,
    private _sessionStorageService: SessionStorageService
  ) {}
  showUser = false;

  /**
   * Rol Supervisor (backend): solo tiene acceso a Facturación de Rutas (/fr/*) y a DTE de clientes,
   * así que el menú muestra solo esos dos módulos. Se lee en cada render porque el sidebar puede
   * existir antes del login.
   */
  get esSupervisor(): boolean {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usuario: any = this._sessionStorageService.getItem("data_user");
    return String(usuario?.rol ?? "").trim().toUpperCase() === "SUPERVISOR";
  }

  ngOnInit(): void {
    this._chanelHeaderService.channelHeader$.subscribe((value: any) => {
      console.log(value);
    });

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    this.datoUsuario = this._sessionStorageService.getItem("data_user");
  }

  Clienteclick(): void {
    void this._router.navigateByUrl("/dte");
  }
  Proveedorclick(): void {
    void this._router.navigateByUrl("/proveedor");
  }
  Contingenciaclick(): void {
    void this._router.navigateByUrl("/contingencia");
  }
  Usuarioclick(): void {
    void this._router.navigateByUrl("/usuarios");
  }
  FRclick(): void {
    void this._router.navigateByUrl("/fr");
  }
  Metasclick(): void {
    void this._router.navigateByUrl("/metas");
  }
}

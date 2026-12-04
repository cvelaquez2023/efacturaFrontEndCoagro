/* eslint-disable @typescript-eslint/no-explicit-any */
import { SessionStorageService } from "./../../../services/local/storage/storage.service";
import { Router } from "@angular/router";
import { ChanelHeaderService } from "./../../../services/local/chanel-header.service";
import { Component, OnInit } from "@angular/core";
import { ISesionRol, ModuloMenu, nombreRol, puedeVerModulo, rolDe } from "@app/config/roles-usuario";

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
   * El menú muestra solo los módulos del rol del usuario (config/roles-usuario.ts, igual que el
   * backend). Se lee en cada render porque el sidebar puede existir antes del login.
   */
  private get _sesion(): ISesionRol {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usuario: any = this._sessionStorageService.getItem("data_user");
    return { rol: String(usuario?.rol ?? ""), usuario_id: Number(usuario?.usuario_id) || null };
  }

  private get _rol(): string {
    return this._sesion.rol ?? "";
  }

  ve(modulo: ModuloMenu): boolean {
    return puedeVerModulo(this._sesion, modulo);
  }

  get tieneModulos(): boolean {
    return !!rolDe(this._rol)?.modulos.length;
  }

  get nombreRolUsuario(): string {
    return nombreRol(this._rol);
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

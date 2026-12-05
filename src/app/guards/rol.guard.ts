import { Injectable } from "@angular/core";
import { ActivatedRouteSnapshot, CanActivateChild, Router, RouterStateSnapshot, UrlTree } from "@angular/router";
import { modulosDeUrl, nombreRol, puedeVerModulo } from "@app/config/roles-usuario";
import { SessionStorageService } from "@app/services/local/storage/storage.service";
import { SnotifyPosition, SnotifyService } from "ng-snotify";

/**
 * Impide abrir por URL un módulo que el rol del usuario no puede ver (el menú ya los oculta).
 * Va como canActivateChild de la ruta raíz, así cubre todos los módulos sin tocar cada routing.
 */
@Injectable({ providedIn: "root" })
export class RolGuard implements CanActivateChild {
  constructor(
    private _sessionStorageService: SessionStorageService,
    private _router: Router,
    private _snotifyService: SnotifyService
  ) {}

  canActivateChild(_route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean | UrlTree {
    const modulos = modulosDeUrl(state.url);
    if (!modulos.length) return true;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usuario: any = this._sessionStorageService.getItem("data_user");
    const rol = String(usuario?.rol ?? "");
    const sesion = { rol, usuario_id: Number(usuario?.usuario_id) || null };
    if (modulos.some((m) => puedeVerModulo(sesion, m))) return true;

    this._snotifyService.warning(`Su rol (${nombreRol(rol) || "sin rol"}) no tiene acceso a ese módulo.`, {
      position: SnotifyPosition.rightTop,
    });
    return this._router.parseUrl("/");
  }
}

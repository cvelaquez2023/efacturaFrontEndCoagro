import { Component, OnInit } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { CONFIGS_BD } from "../../bon-desc.model";

/** Clave de cada pestaña en ?tab= (la de condiciones va después de las de CONFIGS_BD). */
const CLAVES_TAB = [...CONFIGS_BD.map((c) => c.recurso + (c.porLineaNegocio ? "Linea" : "")), "condiciones"];

/**
 * FR → Ofertas y Descuentos → Bonificaciones y Descuentos: las tablas de erpadmin que baja la handheld
 * (descuento y bonificación, por cliente o por línea de negocio), cada una en su pestaña, y al final
 * las Condiciones Especiales por Cliente (FR_CONDICION_CLIENTE).
 * ?tab=condiciones abre directo esa pestaña (la ruta vieja /fr/condiciones-cliente redirige aquí).
 */
@Component({
  selector: "app-bonificaciones-descuentos-page",
  templateUrl: "./bonificaciones-descuentos-page.component.html",
  styleUrls: ["./bonificaciones-descuentos-page.component.scss"],
})
export class BonificacionesDescuentosPageComponent implements OnInit {
  readonly configs = CONFIGS_BD;
  tab = 0;

  constructor(private _route: ActivatedRoute, private _router: Router) {}

  ngOnInit(): void {
    const i = CLAVES_TAB.indexOf(String(this._route.snapshot.queryParamMap.get("tab") ?? ""));
    if (i >= 0) this.tab = i;
  }

  /** Deja la pestaña en la URL para que al recargar o compartir el enlace se abra la misma. */
  cambioTab(i: number): void {
    void this._router.navigate([], {
      relativeTo: this._route,
      queryParams: { tab: CLAVES_TAB[i] },
      replaceUrl: true,
    });
  }
}

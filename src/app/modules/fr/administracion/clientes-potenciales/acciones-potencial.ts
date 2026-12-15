import { SnotifyPosition, SnotifyService } from "ng-snotify";
import { finalize } from "rxjs/operators";
import { ClientesPotencialesApiService } from "./clientes-potenciales-api.service";
import { IClientePotencial, IConversionPotencial, nombreDia } from "./clientes-potenciales.model";

/** El backend responde "El cliente potencial no existe…" cuando ya fue convertido o rechazado. */
export function potencialYaNoExiste(errores: string[] | undefined): boolean {
  return (errores || []).some((e) => /cliente potencial no existe/i.test(e));
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Resumen de la conversión; avisa las rutas donde el cliente real ya estaba y el `aviso` de la carga. */
export function avisarConversion(snotify: SnotifyService, r: IConversionPotencial, aviso?: string): void {
  const nuevas = (r.rutas || []).filter((x) => !x.yaAsignado);
  const ya = (r.rutas || []).filter((x) => x.yaAsignado);
  const rutasTexto = nuevas.map((x) => `Ruta ${x.RUTA}${nombreDia(x.DIA) ? ", " + nombreDia(x.DIA).toLowerCase() : ""}`).join("; ");
  const partes = [
    `Convertido a ${r.CLIENTE}${r.NOMBRE ? " – " + r.NOMBRE : ""}.`,
    rutasTexto ? `${rutasTexto}.` : "",
    `Se pasaron ${plural(Number(r.visitas) || 0, "visita", "visitas")} y ${plural(Number(r.cotizaciones) || 0, "cotización", "cotizaciones")}.`,
  ].filter(Boolean);
  snotify.success(partes.join(" "), { position: SnotifyPosition.rightTop, timeout: 15000, showProgressBar: true });

  if (ya.length) {
    snotify.warning(
      `El cliente ${r.CLIENTE} ya estaba en ${ya.length === 1 ? "la ruta" : "las rutas"} ${ya.map((x) => x.RUTA).join(", ")} ` +
        `y conserva su día propio.`,
      { position: SnotifyPosition.rightTop, timeout: 15000 }
    );
  }
  if (aviso) {
    snotify.warning(aviso, { position: SnotifyPosition.rightTop, timeout: 20000 });
  }
}

/** Confirmación (irreversible) y DELETE del potencial. */
export function confirmarRechazo(
  snotify: SnotifyService,
  api: ClientesPotencialesApiService,
  p: IClientePotencial,
  cb: { inicio: () => void; fin: () => void; listo: () => void; noExiste: () => void }
): void {
  const nombre = String(p.NOM_CLT || p.RAZONSOCIAL || p.ALIAS || "").trim();
  snotify.confirm(
    `¿Rechazar el cliente potencial ${nombre ? `"${nombre}" ` : ""}(${p.COD_CLT})? Se borra y desaparece de la ruta del vendedor. No se puede deshacer.`,
    {
      position: SnotifyPosition.rightTop,
      timeout: 0,
      closeOnClick: false,
      buttons: [
        {
          text: "SI, RECHAZAR",
          bold: true,
          action: (toast) => {
            snotify.remove(toast.id);
            cb.inicio();
            api
              .rechazar(p.COD_CLT)
              .pipe(finalize(() => cb.fin()))
              .subscribe({
                next: (r) => {
                  if (!r.success) {
                    snotify.error((r.errors || []).join(". ") || "No se pudo rechazar", { position: SnotifyPosition.rightTop, timeout: 10000 });
                    if (potencialYaNoExiste(r.errors)) cb.noExiste();
                    return;
                  }
                  snotify.success(`Cliente potencial ${p.COD_CLT} rechazado`, { position: SnotifyPosition.rightTop });
                  cb.listo();
                },
                error: () => snotify.error("No se pudo rechazar el cliente potencial", { position: SnotifyPosition.rightTop }),
              });
          },
        },
        { text: "CANCELAR", action: (toast) => snotify.remove(toast.id) },
      ],
    }
  );
}

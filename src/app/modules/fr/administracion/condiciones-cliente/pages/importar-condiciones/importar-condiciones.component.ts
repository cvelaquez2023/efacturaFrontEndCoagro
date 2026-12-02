import { Component } from "@angular/core";
import { MatDialogRef } from "@angular/material/dialog";
import { forkJoin, from, of } from "rxjs";
import { catchError, map, mergeMap, toArray } from "rxjs/operators";
import { hoyIso } from "../../../../reportes/shared/reporte-utils";
import { ArticulosClasificacionService, IArticuloClasif } from "../../../bonificaciones-descuentos/articulos-clasificacion.service";
import { CatalogosComercialesService } from "../../../condiciones-comerciales-shared/catalogos-comerciales.service";
import { Alcance, ICodigoNombre, ICondicionCliente, ICondicionClienteBody } from "../../../condiciones-comerciales-shared/condiciones-comerciales.model";
import { fechaExcel, leerXlsx } from "../../../condiciones-comerciales-shared/leer-xlsx";
import { CondicionClienteApiService } from "../../service/condicion-cliente-api.service";

/** Encabezados de la plantilla condiciones_especiales_*.xlsx (hoja "Condiciones"). */
const COLUMNAS = {
  cliente: ["CODIGO CLIENTE", "CLIENTE"],
  objetivo: ["PRODUCTO, FAMILIA O LINEA", "PRODUCTO", "OBJETIVO"],
  descuento: ["DESCUENTO MAX %", "DESCUENTO MAX", "DESCUENTO"],
  precio: ["PRECIO ESPECIAL $ SIN IVA", "PRECIO ESPECIAL"],
  desde: ["DESDE UNIDADES", "CANTIDAD MINIMA"],
  hasta: ["VIGENTE HASTA (DD/MM/AAAA)", "VIGENTE HASTA", "FECHA FIN"],
};
const CONCURRENCIA = 4;

const norm = (v: unknown): string =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

const numero = (v: string): number | null => {
  const t = (v ?? "").trim().replace(/[$%\s]/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

export type EstadoFila = "nueva" | "reemplaza" | "error" | "omitida";

export interface IFilaImportacion {
  fila: number;
  clienteTexto: string;
  cliente: string;
  clienteNombre: string;
  objetivoTexto: string;
  alcance: Alcance | null;
  valor: string;
  valorDescripcion: string;
  descuentoMax: number | null;
  precioEspecial: number | null;
  cantidadMin: number | null;
  fechaFin: string | null;
  estado: EstadoFila;
  errores: string[];
  existenteId: number | null;
  existenteInicio: string | null;
  resultado?: "ok" | "error";
  resultadoTexto?: string;
}

const NOMBRE_ALCANCE: Record<Alcance, string> = { A: "Producto", L: "Línea", T: "Familia (texto)" };

/**
 * Importa la plantilla de Condiciones Especiales (Excel) a FR_CONDICION_CLIENTE:
 *  - CÓDIGO CLIENTE: con o sin ceros a la izquierda (se completa a 5 dígitos y se valida en el ERP).
 *  - PRODUCTO, FAMILIA O LÍNEA: código exacto de artículo -> alcance A; nombre de línea (CALOX,
 *    REVEEX, MSD...; se traduce a la CLASIFICACION 3 con la hoja "Catálogo" o el nombre de la
 *    línea) -> alcance L; si no, texto contenido en la descripción (CREDELIO, BRAVECTO) -> alcance T.
 *  - Si el cliente ya tiene una condición para el mismo producto/línea/familia se reemplaza (PUT);
 *    sus demás condiciones no se tocan.
 */
@Component({
  selector: "app-importar-condiciones",
  templateUrl: "./importar-condiciones.component.html",
  styleUrls: ["./importar-condiciones.component.scss"],
})
export class ImportarCondicionesComponent {
  constructor(
    private _ref: MatDialogRef<ImportarCondicionesComponent, boolean>,
    private _api: CondicionClienteApiService,
    private _catalogos: CatalogosComercialesService,
    private _articulos: ArticulosClasificacionService
  ) {}

  readonly nombreAlcance = NOMBRE_ALCANCE;
  readonly columnas = ["fila", "cliente", "objetivo", "condicion", "hasta", "estado"];

  archivo = "";
  leyendo = false;
  guardando = false;
  terminado = false;
  errorArchivo = "";
  filas: IFilaImportacion[] = [];
  progreso = 0;
  huboCambios = false;

  get validas(): IFilaImportacion[] {
    return this.filas.filter((f) => f.estado === "nueva" || f.estado === "reemplaza");
  }
  get cuenta(): Record<EstadoFila, number> {
    const c = { nueva: 0, reemplaza: 0, error: 0, omitida: 0 } as Record<EstadoFila, number>;
    this.filas.forEach((f) => c[f.estado]++);
    return c;
  }
  get correctas(): number {
    return this.filas.filter((f) => f.resultado === "ok").length;
  }
  get fallidas(): number {
    return this.filas.filter((f) => f.resultado === "error").length;
  }

  elegirArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = "";
    if (!archivo) return;
    if (!/\.xlsx$/i.test(archivo.name)) {
      this.errorArchivo = "Solo se aceptan archivos de Excel .xlsx (la plantilla condiciones_especiales_*.xlsx).";
      return;
    }
    this.archivo = archivo.name;
    this.errorArchivo = "";
    this.filas = [];
    this.terminado = false;
    this.leyendo = true;
    leerXlsx(archivo)
      .then((hojas) => this._procesar(hojas))
      .catch((e: unknown) => {
        this.leyendo = false;
        this.errorArchivo = e instanceof Error ? e.message : "No se pudo leer el archivo.";
      });
  }

  private _procesar(hojas: Record<string, string[][]>): void {
    const nombreHoja =
      Object.keys(hojas).find((n) => norm(n) === "CONDICIONES") ?? Object.keys(hojas)[0];
    const datos = hojas[nombreHoja] ?? [];
    const iEnc = datos.findIndex((f) => f.some((c) => COLUMNAS.objetivo.includes(norm(c))));
    if (iEnc < 0) {
      this.leyendo = false;
      this.errorArchivo = 'No se encontró la columna "PRODUCTO, FAMILIA O LÍNEA". Use la plantilla de condiciones especiales.';
      return;
    }
    const enc = datos[iEnc].map(norm);
    const col = (claves: string[]) => enc.findIndex((h) => claves.includes(h));
    const ix = {
      cliente: col(COLUMNAS.cliente),
      objetivo: col(COLUMNAS.objetivo),
      descuento: col(COLUMNAS.descuento),
      precio: col(COLUMNAS.precio),
      desde: col(COLUMNAS.desde),
      hasta: col(COLUMNAS.hasta),
    };
    const celda = (f: string[], i: number) => (i >= 0 ? String(f[i] ?? "").trim() : "");
    const crudas = datos
      .map((f, i) => ({ f, n: i + 1 }))
      .slice(iEnc + 1)
      .filter(({ f }) => celda(f, ix.cliente) || celda(f, ix.objetivo));

    // Hoja "Catálogo" (opcional): CÓDIGO -> LÍNEA, para traducir el nombre de la línea a su CLASIFICACION 3.
    const hojaCat = Object.keys(hojas).find((n) => norm(n) === "CATALOGO");
    const catalogo: { codigo: string; linea: string }[] = [];
    if (hojaCat) {
      const c = hojas[hojaCat];
      const e = (c[0] ?? []).map(norm);
      const iCod = e.findIndex((h) => h === "CODIGO");
      const iLin = e.findIndex((h) => h === "LINEA");
      if (iCod >= 0 && iLin >= 0) {
        c.slice(1).forEach((f) => {
          if (f[iCod] && f[iLin]) catalogo.push({ codigo: String(f[iCod]).trim(), linea: norm(f[iLin]) });
        });
      }
    }

    const codigosCliente = [...new Set(crudas.map(({ f }) => this._codigoCliente(celda(f, ix.cliente))))].filter(Boolean);
    forkJoin({
      articulos: this._articulos.getArticulos(),
      lineas: this._catalogos.getLineas(),
      existentes: this._api.getCondiciones({}).pipe(catchError(() => of([] as ICondicionCliente[]))),
      nombres: codigosCliente.length
        ? forkJoin(codigosCliente.map((c) => this._catalogos.nombreCliente(c)))
        : of([] as (string | null)[]),
    }).subscribe({
      next: ({ articulos, lineas, existentes, nombres }) => {
        const nombreCliente = new Map(codigosCliente.map((c, i) => [c, nombres[i]]));
        const resolverObjetivo = this._resolvedorObjetivo(articulos, lineas, catalogo);
        const existente = new Map(
          existentes.map((c) => [`${c.CLIENTE}|${c.ALCANCE}|${norm(c.VALOR)}`, c] as [string, ICondicionCliente])
        );
        const hoy = hoyIso();
        const filas = crudas.map(({ f, n }) => {
          const clienteTexto = celda(f, ix.cliente);
          const cliente = this._codigoCliente(clienteTexto);
          const objetivoTexto = celda(f, ix.objetivo);
          const obj = resolverObjetivo(objetivoTexto);
          const descuento = numero(celda(f, ix.descuento));
          const precio = numero(celda(f, ix.precio));
          const desde = numero(celda(f, ix.desde));
          const hastaTexto = celda(f, ix.hasta);
          const fechaFin = fechaExcel(hastaTexto);
          const errores: string[] = [];
          const nombre = nombreCliente.get(cliente) ?? null;
          if (!cliente) errores.push("Falta el código de cliente");
          else if (!nombre) errores.push(`El cliente ${cliente} no existe en el ERP`);
          if (!obj) errores.push(`"${objetivoTexto}" no es un producto, línea ni familia del catálogo`);
          if (Number.isNaN(descuento) || (descuento !== null && (descuento <= 0 || descuento > 100)))
            errores.push("El descuento debe ser mayor que 0 y hasta 100");
          if (Number.isNaN(precio) || (precio !== null && precio <= 0)) errores.push("El precio especial debe ser mayor que 0");
          if (descuento === null && precio === null) errores.push("Indique el descuento máximo o el precio especial");
          if (precio !== null && obj && obj.alcance !== "A")
            errores.push("El precio especial solo aplica con el código exacto de un producto");
          if (Number.isNaN(desde) || (desde !== null && (!Number.isInteger(desde) || desde < 1)))
            errores.push("Desde unidades debe ser un número entero mayor que 0");
          if (hastaTexto && !fechaFin) errores.push(`Fecha "${hastaTexto}" no válida (use dd/mm/aaaa)`);
          else if (fechaFin && fechaFin < hoy) errores.push(`La fecha ${fechaFin} ya pasó`);

          const previa = obj ? existente.get(`${cliente}|${obj.alcance}|${norm(obj.valor)}`) : undefined;
          return {
            fila: n,
            clienteTexto,
            cliente,
            clienteNombre: nombre || "",
            objetivoTexto,
            alcance: obj?.alcance ?? null,
            valor: obj?.valor ?? "",
            valorDescripcion: obj?.descripcion ?? "",
            // Con precio especial no se permite descuento adicional: solo se guarda el precio.
            descuentoMax: precio !== null ? null : descuento,
            precioEspecial: precio,
            cantidadMin: desde,
            fechaFin,
            estado: errores.length ? "error" : previa ? "reemplaza" : "nueva",
            errores,
            existenteId: previa?.ID ?? null,
            existenteInicio: previa?.FECHA_INICIO ?? null,
          } as IFilaImportacion;
        });
        // Si el archivo repite cliente + producto/línea, gana la última fila.
        const vistas = new Set<string>();
        for (let i = filas.length - 1; i >= 0; i--) {
          const f = filas[i];
          if (f.estado === "error") continue;
          const clave = `${f.cliente}|${f.alcance}|${norm(f.valor)}`;
          if (vistas.has(clave)) {
            f.estado = "omitida";
            f.errores = [`Repetida: se usa la fila ${filas.find((x, j) => j > i && `${x.cliente}|${x.alcance}|${norm(x.valor)}` === clave)?.fila}`];
          }
          vistas.add(clave);
        }
        this.filas = filas;
        this.leyendo = false;
        if (!filas.length) this.errorArchivo = "La hoja no tiene condiciones.";
      },
      error: () => {
        this.leyendo = false;
        this.errorArchivo = "No se pudieron cargar los catálogos (clientes / artículos). Revise la conexión con el backend.";
      },
    });
  }

  /** "986" -> "00986": los códigos del ERP son de 5 dígitos; Excel suele quitar los ceros. */
  private _codigoCliente(texto: string): string {
    const t = (texto ?? "").trim().toUpperCase();
    return /^\d{1,4}$/.test(t) ? t.padStart(5, "0") : t;
  }

  private _resolvedorObjetivo(
    articulos: IArticuloClasif[],
    lineas: ICodigoNombre[],
    catalogo: { codigo: string; linea: string }[]
  ): (texto: string) => { alcance: Alcance; valor: string; descripcion: string } | null {
    const porCodigo = new Map(articulos.map((a) => [a.codigo.toUpperCase(), a]));
    const nombreLinea = new Map(lineas.map((l) => [l.codigo, l.nombre]));
    // Nombre de línea de la hoja Catálogo -> CLASIFICACION 3 más frecuente de sus artículos.
    const votos = new Map<string, Map<string, number>>();
    catalogo.forEach(({ codigo, linea }) => {
      const a = porCodigo.get(codigo.toUpperCase());
      if (!a?.linea) return;
      const m = votos.get(linea) ?? new Map<string, number>();
      m.set(a.linea, (m.get(a.linea) ?? 0) + 1);
      votos.set(linea, m);
    });
    const lineaPorNombre = new Map<string, string>();
    votos.forEach((m, linea) => lineaPorNombre.set(linea, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]));

    return (texto: string) => {
      const t = norm(texto);
      if (!t) return null;
      const art = porCodigo.get(t) ?? (/^\d+$/.test(t) ? porCodigo.get(t.padStart(5, "0")) : undefined);
      if (art) return { alcance: "A", valor: art.codigo, descripcion: art.descripcion };
      const porCodigoLinea = lineas.find((l) => l.codigo === t);
      if (porCodigoLinea) return { alcance: "L", valor: porCodigoLinea.codigo, descripcion: porCodigoLinea.nombre };
      const c3 =
        lineaPorNombre.get(t) ??
        lineas.find((l) => norm(l.nombre).split(/[^A-Z0-9]+/).includes(t) || norm(l.nombre) === t)?.codigo;
      if (c3) return { alcance: "L", valor: c3, descripcion: `${texto.trim().toUpperCase()} · ${nombreLinea.get(c3) ?? c3}` };
      const coinciden = articulos.filter((a) => norm(a.descripcion).includes(t)).length;
      if (coinciden) return { alcance: "T", valor: t, descripcion: `Productos que contienen "${t}" (${coinciden})` };
      return null;
    };
  }

  importar(): void {
    const pendientes = this.validas;
    if (!pendientes.length) return;
    this.guardando = true;
    this.progreso = 0;
    const hoy = hoyIso();
    from(pendientes)
      .pipe(
        mergeMap((f) => {
          const body: ICondicionClienteBody = {
            cliente: f.cliente,
            alcance: f.alcance!,
            valor: f.valor,
            descuentoMax: f.descuentoMax,
            precioEspecial: f.precioEspecial,
            cantidadMin: f.cantidadMin,
            fechaInicio: f.existenteInicio && f.existenteInicio <= hoy ? f.existenteInicio : hoy,
            fechaFin: f.fechaFin,
            activa: "S",
            notas: null,
          };
          const llamada =
            f.existenteId !== null
              ? this._api.updateCondicion(f.existenteId, body)
              : this._api.createCondicion(body, { clienteNombre: f.clienteNombre, valorDescripcion: f.valorDescripcion });
          return llamada.pipe(
            map((r) => {
              f.resultado = r.success ? "ok" : "error";
              f.resultadoTexto = r.success
                ? f.existenteId !== null
                  ? "Reemplazada"
                  : "Creada"
                : r.errors?.join(". ") || "No se pudo guardar";
            }),
            catchError((e: unknown) => {
              f.resultado = "error";
              f.resultadoTexto = (e as { message?: string })?.message || "Error de conexión";
              return of(null);
            }),
            map(() => (this.progreso += 1))
          );
        }, CONCURRENCIA),
        toArray()
      )
      .subscribe(() => {
        this.guardando = false;
        this.terminado = true;
        this.huboCambios = this.correctas > 0;
      });
  }

  cerrar(): void {
    this._ref.close(this.huboCambios);
  }

  etiquetaAlcance(a: Alcance | null): string {
    return a ? NOMBRE_ALCANCE[a] : "";
  }

  money(v: number | null): string {
    return v === null ? "" : `$${v.toFixed(2)}`;
  }
}

/**
 * Ficha técnica de artículos (FR → Administración → Ficha Técnica).
 *
 * Backend: /fr/fichaArticulo. No hay tabla: es un PDF por artículo guardado en el servidor
 * (storage/pdf/CINCOH/ficha_articulo/<ARTICULO>.pdf). Que exista el archivo = el artículo tiene
 * ficha; subir otra vez la reemplaza. La app móvil la baja con /fr/mobile/fichaArticulo.
 */
export interface IFichaArticulo {
  ARTICULO: string;
  /** null si el artículo ya no existe en el ERP (la ficha quedó huérfana). */
  DESCRIPCION: string | null;
  /** Bytes. */
  TAMANO: number;
  /** Fecha de la última vez que se subió (ISO). */
  FECHA: string;
}

export interface IResultadoSubida {
  ARTICULO: string;
  DESCRIPCION: string;
  TAMANO: number;
  /** true = ya tenía ficha y se reemplazó. */
  reemplazo: boolean;
}

/** Límite del backend (middleware/subirPdf.js). */
export const MAX_MB_FICHA = 10;

export const tamanoLegible = (bytes: number): string => {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

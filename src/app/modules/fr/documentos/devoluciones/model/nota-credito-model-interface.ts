/**
 * Notas de crédito que envían las handhelds (POST /fr/sync/enviar, notasCredito) y que la web solo
 * consulta: GET /fr/notaCredito (listado) y GET /fr/notaCredito/:cia/:ruta/:notaCredito (detalle).
 * Tablas erpadmin.alFAC_ENC_DEV (encabezado) y alFAC_DET_DEV (líneas), controllers/fr/notaCredito.js.
 * La web no crea, edita ni anula notas de crédito.
 */

/** Encabezado (alFAC_ENC_DEV). Solo se tipan las columnas que usa la pantalla. */
export interface INotaCredito {
  NUM_DEV: string;
  COD_CIA: string;
  COD_ZON: string;
  COD_CLT: string;
  CLIENTE_NOMBRE: string | null;
  RUTA_DESCRIPCION: string | null;
  /** 'YYYY-MM-DD HH:MM:SS' hora local, sin zona. */
  FEC_DEV: string;
  HOR_INI: string | null;
  HOR_FIN: string | null;
  /** 'A' = activa (la app no anula notas de crédito). */
  EST_DEV: string;
  DOC_PRO: string;
  NUM_ITM: number;
  /** Subtotal sin IVA, ya con el descuento aplicado. */
  MON_SIV: number;
  MON_DSC: number;
  MON_IMP_VT: number;
  COD_BOD: string;
  OBS_DEV: string | null;
  /** NUM_FAC del CCF que se modifica. */
  NUM_REF: string | null;
  NCF: string | null;
  /** Número de control del CCF (DTE-03-...). */
  NCFMODIFICADO: string | null;
  TIPO: string | null;
  SUBTIPO: number | null;
  COD_MODIFICACION: string | null;
  /** Descripción de COD_MODIFICACION (catálogo de la app). */
  MOTIVO: string | null;
  RAZON_MODIF: string | null;
  /** Aprobación desde la web (pendiente de backend): 'S' aprobada, 'N' / null pendiente. */
  APROBADO?: string | null;
  APROBADO_POR?: string | null;
  FECHA_APROBACION?: string | null;
  [columna: string]: unknown;
}

/** Línea (alFAC_DET_DEV). */
export interface ILineaNotaCredito {
  COD_ART: string;
  DES_ART: string | null;
  /** B = buen estado, M = mal estado, P = solo monto (sin devolución física). */
  IND_DEV: string;
  IND_DEV_DESCRIPCION: string | null;
  /** Precio × cantidad, antes del descuento. */
  MON_TOT: number;
  MON_PRC_MX: number;
  CNT_MAX: number;
  CNT_MIN: number;
  MON_DSC: number;
  POR_DSC_AP: number;
  PORC_IMPUESTO1: number | null;
  LOTE: string;
  OBS_DEV: string | null;
  /** '0' vendido, '1' bonificación. */
  ART_BON: string;
}

export interface IDetalleNotaCredito {
  encabezado: INotaCredito;
  lineas: ILineaNotaCredito[];
}

export interface IFiltroNotaCredito {
  ruta?: string;
  cliente?: string;
  notaCredito?: string;
  referencia?: string;
  /** EST_DEV: A activa, N anulada. */
  estado?: string;
  /** YYYY-MM-DD, ambos inclusive, sobre FEC_DEV. */
  desde?: string;
  hasta?: string;
}

export const ESTADOS_NC: Record<string, string> = { A: "Activa", N: "Anulada" };

/** Total del documento: subtotal (ya con descuento) + IVA. */
export const totalNotaCredito = (n: Pick<INotaCredito, "MON_SIV" | "MON_IMP_VT">): number =>
  Number(n.MON_SIV || 0) + Number(n.MON_IMP_VT || 0);

/** El backend devuelve 'YYYY-MM-DD HH:MM:SS'; con 'T' el DatePipe la toma como hora local. */
export const fechaLocal = (texto: string | null | undefined): string | null =>
  texto ? String(texto).replace(" ", "T") : null;

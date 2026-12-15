/** Cliente potencial (provisional) que registra el vendedor desde la app: GET /fr/clientePotencial. */
export interface IClientePotencial {
  COD_CLT: string;
  NOM_CLT: string | null;
  ALIAS: string | null;
  DIR_CLT: string | null;
  RAZONSOCIAL: string | null;
  NIT: string | null;
  NRC: string | null;
  codActividad: string | null;
  desActividad: string | null;
  SUBTIPODOC: string | null;
  TIPO_CLI: string | null;
  NIVEL_PRECIO: string | null;
  NOM_CTO: string | null;
  NUM_TEL: string | null;
  CORREO: string | null;
  nomEncargadoCompras: string | null;
  telEncargadoCompras: string | null;
  nomEncargadoPagos: string | null;
  telEncargadoPagos: string | null;
  DEPARTAMENTO: string | null;
  MUNICIPIO: string | null;
  DISTRITO: string | null;
  DIVISION_GEOGRAFICA1: string | null;
  DIVISION_GEOGRAFICA2: string | null;
  DIVISION_GEOGRAFICA3: string | null;
  RUTA: string | null;
  RUTA_DESCRIPCION: string | null;
  /** 1 = lunes … 7 = domingo. */
  DIA: number | null;
  ORDEN: number | null;
  AGENTE: string | null;
  AGENTE_NOMBRE: string | null;
  HANDHELD: string | null;
  LATITUD: number | string | null;
  LONGITUD: number | string | null;
  /** URL de Google Maps o null. */
  MAPA: string | null;
  VISITAS: number | null;
  COTIZACIONES: number | null;
}

export interface IFiltroClientePotencial {
  q?: string | null;
  ruta?: string | null;
}

/** Resultado de PUT /fr/clientePotencial/:codClt/convertir. */
export interface IConversionPotencial {
  COD_CLT: string;
  CLIENTE: string;
  NOMBRE: string | null;
  rutas: { RUTA: string; DIA: number | null; yaAsignado: boolean }[];
  visitas: number;
  cotizaciones: number;
  cotizacionesPendientes?: number;
  ubicaciones?: number;
  cargaAlMovil?: unknown;
}

/** Cliente del ERP (GET /fr/clienteErp). */
export interface IClienteErpBusqueda {
  CLIENTE: string;
  NOMBRE: string | null;
  ALIAS?: string | null;
}

export const DIAS_SEMANA = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export function nombreDia(dia: number | string | null | undefined): string {
  const n = Number(dia);
  return Number.isInteger(n) && n >= 1 && n <= 7 ? DIAS_SEMANA[n] : "";
}

/** "—" para lo vacío (el vendedor llena muchos campos de forma opcional). */
export function valor(v: unknown): string {
  if (v === null || v === undefined) return "—";
  const t = String(v).trim();
  return t ? t : "—";
}

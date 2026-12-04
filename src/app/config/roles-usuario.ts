/**
 * Roles de usuario del sistema web y qué módulos del menú puede ver cada uno.
 *
 * Debe coincidir con lo que valida el backend (middleware/rol.js + checkRol en cada ruta):
 *  - Admin:      todo.
 *  - Supervisor: /fr/* (Facturación de Rutas) y los DTE de clientes (/dte, /documentos, /envioMH).
 *  - FAC:        solo DTE de clientes (/dte, /documentos, /envioMH).
 *  - RUTA:       solo la app móvil (/fr/mobile, /fr/sync); no entra al sistema web.
 * Ojo: el rol "Fr" aparece en algunas rutas del backend pero routes/fr/index.js exige
 * Admin o Supervisor para todo /fr, así que no sirve y no se ofrece.
 */
export type ModuloMenu =
  | "dte"
  | "proveedor"
  | "contingencia"
  | "usuarios"
  | "fr"
  | "metas"
  | "cg";

export interface IRolUsuario {
  /** Valor que se guarda en dte.dbo.usuario.rol (sensible a mayúsculas, como el backend). */
  codigo: string;
  nombre: string;
  descripcion: string;
  modulos: ModuloMenu[];
  /** false = rol de la app móvil; no se asigna desde Usuarios. */
  web: boolean;
}

const TODOS: ModuloMenu[] = ["dte", "proveedor", "contingencia", "usuarios", "fr", "metas", "cg"];

export const ROLES_USUARIO: IRolUsuario[] = [
  {
    codigo: "Admin",
    nombre: "Administrador",
    descripcion: "Todos los módulos, incluida la administración de usuarios.",
    modulos: TODOS,
    web: true,
  },
  {
    codigo: "Supervisor",
    nombre: "Supervisor",
    descripcion: "Solo Facturación de Rutas (incluye aprobar cobros y devoluciones).",
    modulos: ["fr"],
    web: true,
  },
  {
    codigo: "FAC",
    nombre: "Facturación DTE",
    descripcion: "Solo Clientes-DTEs (emisión y envío a Hacienda).",
    modulos: ["dte"],
    web: true,
  },
  {
    codigo: "RUTA",
    nombre: "Vendedor (app móvil)",
    descripcion: "Solo la app móvil. Se registran desde la app y se aprueban en Usuarios App Móvil.",
    modulos: [],
    web: false,
  },
];

/** Roles que se pueden asignar desde la pantalla de Usuarios. */
export const ROLES_WEB = ROLES_USUARIO.filter((r) => r.web);

/**
 * Rol de un usuario a partir del texto guardado. Igual que el backend (rolesByUser.includes(rol)),
 * un valor viejo como "FAC01" cuenta como FAC.
 */
export function rolDe(rol: string | null | undefined): IRolUsuario | undefined {
  const valor = String(rol ?? "").trim();
  if (!valor) return undefined;
  return (
    ROLES_USUARIO.find((r) => r.codigo.toUpperCase() === valor.toUpperCase()) ??
    ROLES_USUARIO.find((r) => valor.includes(r.codigo))
  );
}

export function nombreRol(rol: string | null | undefined): string {
  return rolDe(rol)?.nombre ?? String(rol ?? "").trim();
}

/**
 * Únicos usuarios (dte.dbo.usuario.usuario_id) que ven el módulo Usuarios y pueden cambiar roles,
 * aunque haya otros Admin. 6 = Carlos Velásquez. Para dar este permiso a alguien más, agregar su id.
 * Nota: el backend (PUT /auth/usuario/:id) acepta a cualquier Admin; esto lo limita en la web.
 */
export const USUARIOS_ADMINISTRAN_ROLES: number[] = [6];

export function administraRoles(usuarioId: number | null | undefined): boolean {
  return USUARIOS_ADMINISTRAN_ROLES.includes(Number(usuarioId));
}

/** Datos de sesión que hacen falta para decidir qué módulos ve el usuario. */
export interface ISesionRol {
  rol?: string | null;
  usuario_id?: number | null;
}

export function puedeVerModulo(sesion: ISesionRol | null | undefined, modulo: ModuloMenu): boolean {
  if (!rolDe(sesion?.rol)?.modulos.includes(modulo)) return false;
  if (modulo === "usuarios") return administraRoles(sesion?.usuario_id);
  return true;
}

/**
 * Módulos que dan acceso a una URL. Varios módulos comparten prefijo (Contingencia vive en
 * /proveedor y las tablas de AS en /dte), por eso se devuelve una lista: basta con tener uno.
 * Lista vacía = página libre (inicio).
 */
export function modulosDeUrl(url: string): ModuloMenu[] {
  const ruta = url.split(/[?#]/)[0].toLowerCase();
  const empieza = (p: string) => ruta === p || ruta.startsWith(p + "/");
  if (empieza("/dte/usuarios")) return ["usuarios"];
  if (empieza("/dte/proveedor")) return ["proveedor"];
  if (empieza("/dte/contingencia")) return ["contingencia"];
  if (empieza("/fr")) return ["fr"];
  if (empieza("/metas")) return ["metas"];
  if (empieza("/cg")) return ["cg"];
  if (empieza("/proveedor")) return ["proveedor", "contingencia"];
  if (empieza("/dte")) return ["dte"];
  return [];
}

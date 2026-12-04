export interface IDataUser {
  token: string;
  nombres: string;
  isAdmin: boolean;
  email: string;
  rol: string;
  /** dte.dbo.usuario.usuario_id (sesiones abiertas antes de este cambio no lo traen). */
  usuario_id?: number;
  empresa: string;
  empresaNombre: string;
}

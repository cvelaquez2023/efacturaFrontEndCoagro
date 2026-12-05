import { HttpClient } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { map } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { IResponse } from "@app/shared/api-models-base-interface";

const URL_PEDIDO = environment.host + "/fr/pedido";

/** Encabezado de GET /fr/pedido/:cia/:pedido (erpadmin.alFAC_ENC_PED + nombres). */
export interface IEncabezadoPedido {
  COD_CIA: string;
  NUM_PED: string;
  COD_ZON: string;
  COD_CLT: string;
  CLIENTE_NOMBRE: string | null;
  RUTA_DESCRIPCION: string | null;
  TIP_DOC: string | null;
  FEC_PED: string;
  HOR_INI: string | null;
  HOR_FIN: string | null;
  MON_IMP_VT: number | null;
  MON_CIV: number | null;
  MON_SIV: number | null;
  MON_DSC: number | null;
  NUM_ITM: number | null;
  OBS_PED: string | null;
  DOC_PRO: string | null;
  ESTADO: string | null;
  COD_CND: string | null;
  COD_BOD: string | null;
  NIVEL_PRECIO: string | null;
  DESC1?: number | null;
  DESC2?: number | null;
  MONT_DESC1?: number | null;
  MONT_DESC2?: number | null;
}

/** Línea de alFAC_DET_PED. En las bonificadas el backend deja precio y total en 0. */
export interface ILineaPedidoDetalle {
  NUM_LN: number;
  COD_ART: string;
  DES_ART: string | null;
  CNT_MAX: number;
  MON_PRC_MX: number;
  POR_DSC_AP: number;
  MON_DSC: number;
  MON_TOT: number;
  BONIFICADA: boolean;
  PRECIO_LISTA_BON?: number;
}

export interface IDetallePedido {
  encabezado: IEncabezadoPedido;
  lineas: ILineaPedidoDetalle[];
}

export const tipoDocumentoPedido = (tip: string | null | undefined): string =>
  String(tip ?? "").trim() === "C" ? "Cotización" : "Pedido";

export const estadoErpPedido = (docPro: string | null | undefined): string =>
  String(docPro ?? "").trim() === "S" ? "Cargado al ERP" : "Pendiente de cargar al ERP";

/** Total neto de una línea (MON_TOT es cantidad × precio, antes del descuento). */
export const netoLinea = (l: ILineaPedidoDetalle): number => Number(l.MON_TOT || 0) - Number(l.MON_DSC || 0);

@Injectable({ providedIn: "root" })
export class PedidoDetalleApiService {
  constructor(private _http: HttpClient) {}

  /** GET /fr/pedido/:cia/:pedido: encabezado y líneas del pedido. */
  getDetalle(cia: string, pedido: string): Observable<IDetallePedido> {
    const url = `${URL_PEDIDO}/${encodeURIComponent(cia.trim())}/${encodeURIComponent(pedido.trim())}`;
    return this._http.get<IResponse<IDetallePedido>>(url).pipe(
      map((r) => {
        if (!r.success || !r.result?.encabezado) {
          throw new Error(r.errors?.join(", ") || "No se encontró el pedido");
        }
        return { encabezado: r.result.encabezado, lineas: r.result.lineas || [] };
      })
    );
  }
}

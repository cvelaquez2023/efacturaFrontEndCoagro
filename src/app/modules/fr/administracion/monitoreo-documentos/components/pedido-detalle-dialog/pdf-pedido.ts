import * as pdfMake from "pdfmake/build/pdfmake";
import * as pdfFonts from "pdfmake/build/vfs_fonts";
import { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import {
  anchoUtilPdf,
  encabezadoPdfFr,
  estilosPdfFr,
  layoutTablaPdfFr,
  piePdfFr,
} from "../../../../reportes/shared/pdf-tema-fr";
import { estadoErpPedido, IDetallePedido, netoLinea, tipoDocumentoPedido } from "./pedido-detalle";

// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
(pdfMake as any).vfs = (pdfFonts as any).pdfMake.vfs;

const MARGEN = 36;
const dinero = (v: unknown): string =>
  `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (v: string | null | undefined): string => {
  if (!v) return "";
  const [d, h] = String(v).split(/[ T]/);
  const [a, m, dd] = d.split("-");
  return `${dd}/${m}/${a}${h ? " " + h.slice(0, 5) : ""}`;
};

/** PDF del detalle de un pedido de la handheld (GET /fr/pedido/:cia/:pedido), con el tema de los reportes FR. */
export const abrirPdfPedido = (d: IDetallePedido): void => {
  const e = d.encabezado;
  const ancho = anchoUtilPdf(false, MARGEN, MARGEN);
  const suma = d.lineas.reduce((s, l) => s + Number(l.MON_TOT || 0), 0);
  const titulo = `${tipoDocumentoPedido(e.TIP_DOC)} ${e.NUM_PED}`;

  const cuerpo: TableCell[][] = [
    ["#", "Artículo", "Cant.", "Precio", "% Desc.", "Desc.", "Total"].map((t, i) => ({
      text: t,
      style: "th",
      alignment: i >= 2 ? "right" : "left",
    })),
    ...d.lineas.map((l) => [
      String(l.NUM_LN),
      {
        stack: [
          { text: l.DES_ART || l.COD_ART },
          { text: `Cód. ${l.COD_ART}${l.BONIFICADA ? " · bonificación" : ""}`, fontSize: 7, color: "#777" },
        ],
      },
      { text: String(Number(l.CNT_MAX || 0)), alignment: "right" as const },
      { text: l.BONIFICADA ? "—" : dinero(l.MON_PRC_MX), alignment: "right" as const },
      { text: Number(l.POR_DSC_AP) ? `${Number(l.POR_DSC_AP)} %` : "", alignment: "right" as const },
      { text: Number(l.MON_DSC) ? dinero(l.MON_DSC) : "", alignment: "right" as const },
      { text: l.BONIFICADA ? "Bonificado" : dinero(netoLinea(l)), alignment: "right" as const },
    ]),
  ];

  const totales: Content = {
    columns: [
      { width: "*", text: e.OBS_PED ? `Observaciones: ${e.OBS_PED}` : "", fontSize: 9, color: "#444" },
      {
        width: 200,
        table: {
          widths: ["*", 80],
          body: [
            ["Suma", { text: dinero(suma), alignment: "right" }],
            ["Descuento", { text: dinero(e.MON_DSC), alignment: "right" }],
            ["Subtotal", { text: dinero(e.MON_SIV), alignment: "right" }],
            ["IVA", { text: dinero(e.MON_IMP_VT), alignment: "right" }],
            [{ text: "Total", bold: true }, { text: dinero(e.MON_CIV), alignment: "right", bold: true }],
          ],
        },
        layout: "noBorders",
        fontSize: 9,
      },
    ],
    margin: [0, 10, 0, 0],
  };

  const definicion: TDocumentDefinitions = {
    pageSize: "LETTER",
    pageMargins: [MARGEN, MARGEN, MARGEN, 40],
    info: { title: titulo },
    defaultStyle: { fontSize: 9 },
    styles: estilosPdfFr,
    footer: piePdfFr(MARGEN, MARGEN),
    content: [
      ...encabezadoPdfFr(titulo, ancho, [
        `Cliente: ${e.COD_CLT} - ${e.CLIENTE_NOMBRE || "(no existe en el ERP)"}`,
        `Ruta: ${e.COD_ZON}${e.RUTA_DESCRIPCION ? " - " + e.RUTA_DESCRIPCION : ""}    Fecha: ${fecha(e.HOR_INI || e.FEC_PED)}`,
        `Bodega: ${e.COD_BOD || "-"}    Condición de pago: ${e.COD_CND || "-"}    Nivel de precio: ${e.NIVEL_PRECIO || "-"}`,
        `Estado: ${estadoErpPedido(e.DOC_PRO)}`,
      ]),
      {
        table: { headerRows: 1, widths: [18, "*", 36, 52, 40, 48, 60], body: cuerpo },
        layout: layoutTablaPdfFr,
      },
      totales,
    ],
  };
  pdfMake.createPdf(definicion).open();
};

import * as pdfMake from "pdfmake/build/pdfmake";
import * as pdfFonts from "pdfmake/build/vfs_fonts";
import { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import {
  anchoUtilPdf,
  encabezadoPdfFr,
  estilosPdfFr,
  layoutTablaPdfFr,
  piePdfFr,
} from "../../reportes/shared/pdf-tema-fr";
import { ESTADOS_NC, IDetalleNotaCredito, totalNotaCredito } from "./model/nota-credito-model-interface";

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
const TIPO_DEV: Record<string, string> = { B: "Buen estado", M: "Mal estado", P: "Solo monto" };

/**
 * PDF de una nota de crédito (devolución) con el detalle que devuelve GET /fr/notaCredito/:cia/:ruta/:nc.
 * El backend no tiene PDF de notas de crédito: se arma aquí con el tema de los reportes FR.
 */
export const abrirPdfNotaCredito = (d: IDetalleNotaCredito, nombreRuta = "", ventana: Window | null = null): void => {
  const e = d.encabezado;
  const ancho = anchoUtilPdf(false, MARGEN, MARGEN);
  const bruto = d.lineas.reduce((s, l) => s + Number(l.MON_TOT || 0), 0);

  const cuerpo: TableCell[][] = [
    ["Artículo", "Tipo", "Lote", "Cant.", "Precio", "Desc.", "Total"].map((t, i) => ({
      text: t,
      style: "th",
      alignment: i >= 3 ? "right" : "left",
    })),
    ...d.lineas.map((l) => [
      { stack: [{ text: l.DES_ART || l.COD_ART }, { text: `Cód. ${l.COD_ART}${l.ART_BON === "1" ? " · bonificación" : ""}`, fontSize: 7, color: "#777" }] },
      l.IND_DEV_DESCRIPCION || TIPO_DEV[String(l.IND_DEV).trim()] || l.IND_DEV,
      l.LOTE || "",
      { text: String(Number(l.CNT_MAX || 0)), alignment: "right" as const },
      { text: dinero(l.MON_PRC_MX), alignment: "right" as const },
      { text: Number(l.MON_DSC) ? dinero(l.MON_DSC) : "", alignment: "right" as const },
      { text: dinero(Number(l.MON_TOT || 0) - Number(l.MON_DSC || 0)), alignment: "right" as const },
    ]),
  ];

  const totales: Content = {
    columns: [
      { width: "*", text: e.OBS_DEV ? `Observaciones: ${e.OBS_DEV}` : "", fontSize: 9, color: "#444" },
      {
        width: 200,
        table: {
          widths: ["*", 80],
          body: [
            ["Suma", { text: dinero(bruto), alignment: "right" }],
            ["Descuento", { text: dinero(e.MON_DSC), alignment: "right" }],
            ["Subtotal", { text: dinero(e.MON_SIV), alignment: "right" }],
            ["IVA", { text: dinero(e.MON_IMP_VT), alignment: "right" }],
            [{ text: "Total", bold: true }, { text: dinero(totalNotaCredito(e)), alignment: "right", bold: true }],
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
    info: { title: `Nota de crédito ${e.NUM_DEV}` },
    defaultStyle: { fontSize: 9 },
    styles: estilosPdfFr,
    footer: piePdfFr(MARGEN, MARGEN),
    content: [
      ...encabezadoPdfFr(`Nota de crédito ${e.NUM_DEV}`, ancho, [
        `Cliente: ${e.COD_CLT} - ${e.CLIENTE_NOMBRE || "(no existe en el ERP)"}`,
        `Ruta: ${e.COD_ZON}${nombreRuta || e.RUTA_DESCRIPCION ? " - " + (nombreRuta || e.RUTA_DESCRIPCION) : ""}    Fecha: ${fecha(e.FEC_DEV)}    Estado: ${ESTADOS_NC[e.EST_DEV] || e.EST_DEV}`,
        `Documento de referencia: ${e.NUM_REF || "-"}${e.NCFMODIFICADO ? "    N.º de control: " + e.NCFMODIFICADO : ""}`,
        `Motivo: ${e.MOTIVO || e.COD_MODIFICACION || "-"}${e.RAZON_MODIF && e.RAZON_MODIF !== e.MOTIVO ? " — " + e.RAZON_MODIF : ""}`,
      ]),
      {
        table: { headerRows: 1, widths: ["*", 58, 52, 34, 52, 46, 58], body: cuerpo },
        layout: layoutTablaPdfFr,
      },
      totales,
    ],
  };
  // `ventana` se abre antes de pedir el detalle para que el navegador no la bloquee como emergente.
  pdfMake.createPdf(definicion).open({}, ventana);
};

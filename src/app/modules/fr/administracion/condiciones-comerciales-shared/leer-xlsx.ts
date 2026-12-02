/**
 * Lector mínimo de .xlsx en el navegador (sin librerías): un .xlsx es un ZIP con XML. Se leen el
 * directorio central del ZIP, se descomprimen las entradas con DecompressionStream("deflate-raw")
 * (Chrome/Brave/Edge 103+, Firefox 113+) y se arman las hojas como matrices de texto.
 *
 * Devuelve { nombreHoja: filas[][] } con cada celda como string (vacía = ""). Las fechas que Excel
 * guarda como número de serie se devuelven como ese número en texto; usar `fechaExcel()`.
 */

type Entradas = Map<string, Uint8Array>;

const leerU16 = (d: DataView, o: number) => d.getUint16(o, true);
const leerU32 = (d: DataView, o: number) => d.getUint32(o, true);

async function inflar(datos: Uint8Array): Promise<Uint8Array> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const DS = (window as any).DecompressionStream;
  if (!DS) throw new Error("Este navegador no puede leer archivos .xlsx (actualice Chrome, Brave o Edge).");
  const flujo = new Blob([datos]).stream().pipeThrough(new DS("deflate-raw"));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

async function leerZip(buffer: ArrayBuffer): Promise<Entradas> {
  const d = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  // Fin del directorio central: firma 0x06054b50, buscada desde el final.
  let fin = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (leerU32(d, i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new Error("El archivo no es un Excel .xlsx válido.");
  const total = leerU16(d, fin + 10);
  let p = leerU32(d, fin + 16);
  const decoder = new TextDecoder();
  const entradas: Entradas = new Map();
  for (let n = 0; n < total; n++) {
    if (leerU32(d, p) !== 0x02014b50) break;
    const metodo = leerU16(d, p + 10);
    const tamComp = leerU32(d, p + 20);
    const largoNombre = leerU16(d, p + 28);
    const largoExtra = leerU16(d, p + 30);
    const largoComent = leerU16(d, p + 32);
    const local = leerU32(d, p + 42);
    const nombre = decoder.decode(bytes.subarray(p + 46, p + 46 + largoNombre));
    p += 46 + largoNombre + largoExtra + largoComent;
    if (!/\.(xml|rels)$/i.test(nombre)) continue;
    const inicio = local + 30 + leerU16(d, local + 26) + leerU16(d, local + 28);
    const comp = bytes.subarray(inicio, inicio + tamComp);
    entradas.set(nombre, metodo === 0 ? comp : await inflar(comp));
  }
  return entradas;
}

const xml = (entradas: Entradas, nombre: string): Document | null => {
  const datos = entradas.get(nombre);
  return datos ? new DOMParser().parseFromString(new TextDecoder().decode(datos), "application/xml") : null;
};

/** Elementos por nombre local (los .xlsx usan namespaces con y sin prefijo). */
const hijos = (raiz: Document | Element, local: string): Element[] =>
  Array.from(raiz.getElementsByTagNameNS("*", local));

/** "C12" -> índice de columna 2 (base 0). */
const columnaDe = (ref: string): number => {
  const letras = (ref.match(/^[A-Z]+/) || ["A"])[0];
  return letras.split("").reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
};

export async function leerXlsx(archivo: File): Promise<Record<string, string[][]>> {
  const entradas = await leerZip(await archivo.arrayBuffer());

  const compartidos: string[] = [];
  const ss = xml(entradas, "xl/sharedStrings.xml");
  if (ss) {
    hijos(ss, "si").forEach((si) => compartidos.push(hijos(si, "t").map((t) => t.textContent ?? "").join("")));
  }

  // Nombre de hoja -> archivo (workbook.xml + sus relaciones).
  const libro = xml(entradas, "xl/workbook.xml");
  const rels = xml(entradas, "xl/_rels/workbook.xml.rels");
  if (!libro) throw new Error("El archivo no tiene hojas.");
  const destino = new Map<string, string>();
  if (rels) {
    hijos(rels, "Relationship").forEach((r) => destino.set(r.getAttribute("Id") || "", r.getAttribute("Target") || ""));
  }

  const hojas: Record<string, string[][]> = {};
  hijos(libro, "sheet").forEach((s, i) => {
    const nombre = s.getAttribute("name") || `Hoja${i + 1}`;
    const rid =
      s.getAttribute("r:id") ||
      s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ||
      "";
    let ruta = destino.get(rid) || `worksheets/sheet${i + 1}.xml`;
    ruta = ruta.replace(/^\/?xl\//, "").replace(/^\//, "");
    const doc = xml(entradas, `xl/${ruta}`);
    if (!doc) return;
    const filas: string[][] = [];
    hijos(doc, "row").forEach((fila) => {
      const nFila = Number(fila.getAttribute("r")) - 1;
      const valores: string[] = [];
      hijos(fila, "c").forEach((c, j) => {
        const col = c.getAttribute("r") ? columnaDe(c.getAttribute("r")!) : j;
        const tipo = c.getAttribute("t");
        let v = "";
        if (tipo === "inlineStr") v = hijos(c, "t").map((t) => t.textContent ?? "").join("");
        else {
          const nodo = hijos(c, "v")[0];
          v = nodo?.textContent ?? "";
          if (tipo === "s") v = compartidos[Number(v)] ?? "";
          else if (tipo === "b") v = v === "1" ? "TRUE" : "FALSE";
        }
        valores[col] = v.trim();
      });
      filas[nFila >= 0 ? nFila : filas.length] = Array.from(valores, (x) => x ?? "");
    });
    hojas[nombre] = Array.from(filas, (f) => f ?? []);
  });
  return hojas;
}

/**
 * Fecha de una celda: acepta "dd/mm/aaaa", "aaaa-mm-dd" o el número de serie de Excel.
 * Devuelve 'YYYY-MM-DD' o null si no se reconoce.
 */
export function fechaExcel(v: string): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
  if (m) return valida(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return valida(Number(m[1]), Number(m[2]), Number(m[3]));
  if (/^\d+(\.\d+)?$/.test(t)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}

function valida(a: number, m: number, d: number): string | null {
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d
    ? f.toISOString().slice(0, 10)
    : null;
}

import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { normalizeProductSku } from "@/lib/product-sku";
import { getAdminSessionUser } from "@/lib/session";
import { readJsonEntity, writeJsonEntity } from "@/lib/drive-json-store";
import type { ProductRecord } from "@/app/api/products/route";

const maxFileSize = 10 * 1024 * 1024;
const requiredHeaders = ["sku", "producto (ref.)", "precio actual (ref.)"];

type ImportedProduct = { sku: string; descripcion: string; Valor: number };

function parsePrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+(?:[.,]\d+)?$/.test(trimmed)) return null;
    const price = Number(trimmed.replace(",", "."));
    return Number.isFinite(price) ? price : null;
  }
  if (typeof value === "object" && value !== null && "result" in value) {
    return parsePrice(value.result);
  }
  return null;
}

function getWorksheetProducts(workbook: ExcelJS.Workbook): ImportedProduct[] {
  const worksheet = workbook.getWorksheet("Actualizador Masivo");
  if (!worksheet) throw new Error('No se encontró la hoja "Actualizador Masivo".');

  const columns = new Map<string, number>();
  const duplicateHeaders = new Set<string>();
  worksheet.getRow(1).eachCell((cell, columnNumber) => {
    const header = cell.text.trim().toLowerCase();
    if (!requiredHeaders.includes(header)) return;
    if (columns.has(header)) duplicateHeaders.add(header);
    columns.set(header, columnNumber);
  });

  if (duplicateHeaders.size) {
    throw new Error(`Hay encabezados repetidos: ${[...duplicateHeaders].join(", ")}.`);
  }
  const missingHeaders = requiredHeaders.filter((header) => !columns.has(header));
  if (missingHeaders.length) {
    throw new Error(`Faltan columnas requeridas: ${missingHeaders.join(", ")}.`);
  }

  const skuColumn = columns.get("sku");
  const descriptionColumn = columns.get("producto (ref.)");
  const priceColumn = columns.get("precio actual (ref.)");
  if (skuColumn === undefined || descriptionColumn === undefined || priceColumn === undefined) {
    throw new Error("No se pudieron identificar las columnas requeridas.");
  }
  const products: ImportedProduct[] = [];
  const skuRows = new Map<string, number>();

  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const sku = row.getCell(skuColumn).text.trim();
    const descripcion = row.getCell(descriptionColumn).text.trim();
    const rawPrice = row.getCell(priceColumn).value;
    if (!sku && !descripcion && (rawPrice === null || rawPrice === undefined || rawPrice === "")) continue;

    const price = parsePrice(rawPrice);
    if (!sku || !descripcion || price === null || price < 0) {
      throw new Error(`La fila ${rowNumber} debe tener SKU, producto y un precio numérico no negativo.`);
    }
    if (sku.length > 100 || descripcion.length > 160) {
      throw new Error(`La fila ${rowNumber} supera el largo permitido para SKU o descripción.`);
    }

    const normalizedSku = normalizeProductSku(sku);
    const previousRow = skuRows.get(normalizedSku);
    if (previousRow !== undefined) {
      throw new Error(`El SKU "${sku}" está repetido en las filas ${previousRow} y ${rowNumber}.`);
    }
    skuRows.set(normalizedSku, rowNumber);
    products.push({ sku, descripcion, Valor: price });
  }

  if (!products.length) throw new Error("El archivo no contiene productos para importar.");
  return products;
}

export async function POST(request: Request) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ message: "El formulario del archivo no es válido." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ message: "Seleccioná un archivo válido." }, { status: 400 });
  }
  if (!file.name.toLocaleLowerCase().endsWith(".xlsx")) {
    return Response.json({ message: "El archivo debe tener formato Excel .xlsx." }, { status: 400 });
  }
  if (file.size > maxFileSize) {
    return Response.json({ message: "El archivo supera el límite de 10 MB." }, { status: 413 });
  }

  let importedProducts: ImportedProduct[];
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    importedProducts = getWorksheetProducts(workbook);
  } catch (error) {
    return Response.json({
      message: error instanceof Error ? error.message : "No se pudo leer el archivo Excel.",
    }, { status: 400 });
  }

  try {
    const products = await readJsonEntity<ProductRecord[]>("productos.json", async () => []);
    const productIndexesBySku = new Map<string, number[]>();
    products.forEach((product, index) => {
      if (typeof product.sku !== "string") return;
      const normalizedSku = normalizeProductSku(product.sku);
      if (!normalizedSku) return;
      const indexes = productIndexesBySku.get(normalizedSku) ?? [];
      indexes.push(index);
      productIndexesBySku.set(normalizedSku, indexes);
    });

    for (const product of importedProducts) {
      const matchingIndexes = productIndexesBySku.get(normalizeProductSku(product.sku)) ?? [];
      if (matchingIndexes.length > 1) {
        return Response.json({
          message: `El SKU "${product.sku}" está repetido en el catálogo actual. Corregí esos registros antes de importar.`,
        }, { status: 409 });
      }
    }

    const updatedProducts = [...products];
    let createdCount = 0;
    let updatedCount = 0;
    const modifiedAt = new Date().toISOString();

    for (const importedProduct of importedProducts) {
      const skuKey = normalizeProductSku(importedProduct.sku);
      const matchingIndexes = productIndexesBySku.get(skuKey) ?? [];
      if (matchingIndexes.length === 1) {
        const index = matchingIndexes[0];
        updatedProducts[index] = {
          ...updatedProducts[index],
          sku: importedProduct.sku,
          descripcion: importedProduct.descripcion,
          Valor: importedProduct.Valor,
          fecha_modificacion: modifiedAt,
          usuario_modificacion: admin.idusuario,
        };
        updatedCount += 1;
      } else {
        const product: ProductRecord = {
          idproducto: randomUUID(),
          sku: importedProduct.sku,
          descripcion: importedProduct.descripcion,
          Valor: importedProduct.Valor,
          fecha_modificacion: modifiedAt,
          usuario_modificacion: admin.idusuario,
        };
        productIndexesBySku.set(skuKey, [updatedProducts.length]);
        updatedProducts.push(product);
        createdCount += 1;
      }
    }

    await writeJsonEntity("productos.json", updatedProducts);
    return Response.json({
      message: `Importación completada: ${createdCount} productos agregados y ${updatedCount} actualizados. Los demás productos se conservaron.`,
      createdCount,
      updatedCount,
    });
  } catch (error) {
    console.error("Product import error:", error);
    return Response.json({ message: "No se pudieron guardar los productos importados." }, { status: 503 });
  }
}
import { getAdminSessionUser } from "@/lib/session";
import { readJsonEntity, writeJsonEntity } from "@/lib/drive-json-store";
import type { ProductRecord } from "@/app/api/products/route";
import { getProductReferences } from "@/lib/product-references";
import { hasDuplicateProductSku } from "@/lib/product-sku";

type RouteContext = { params: Promise<{ idproducto: string }> };
type ProductPayload = { sku?: unknown; descripcion?: unknown; Valor?: unknown };

function parseProductPayload(payload: unknown) {
  if (!payload || typeof payload !== "object") return null;

  const productPayload = payload as ProductPayload;
  const descripcion = typeof productPayload.descripcion === "string"
    ? productPayload.descripcion.trim()
    : "";
  const Valor = typeof productPayload.Valor === "number" ? productPayload.Valor : Number.NaN;
  const hasSku = Object.prototype.hasOwnProperty.call(productPayload, "sku");
  const sku = typeof productPayload.sku === "string" ? productPayload.sku.trim() : "";

  if (
    !descripcion ||
    descripcion.length > 160 ||
    !Number.isFinite(Valor) ||
    Valor < 0 ||
    (hasSku && (typeof productPayload.sku !== "string" || sku.length > 100))
  ) return null;
  return { descripcion, Valor, ...(hasSku ? { sku } : {}) };
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ message: "El cuerpo de la solicitud no es válido." }, { status: 400 });
  }

  const input = parseProductPayload(payload);
  if (!input) return Response.json({ message: "Ingresá una descripción y un valor válido." }, { status: 400 });

  const { idproducto } = await params;
  try {
    const items = await readJsonEntity<ProductRecord[]>("productos.json", async () => []);
    const index = items.findIndex((item) => item.idproducto === idproducto);
    if (index === -1) return Response.json({ message: "Producto no encontrado." }, { status: 404 });
    if (input.sku && hasDuplicateProductSku(items, input.sku, idproducto)) {
      return Response.json({ message: "Ya existe otro producto con ese SKU." }, { status: 409 });
    }

    const product: ProductRecord = {
      ...items[index],
      ...input,
      fecha_modificacion: new Date().toISOString(),
      usuario_modificacion: admin.idusuario,
    };
    items[index] = product;
    await writeJsonEntity("productos.json", items);
    return Response.json({ product });
  } catch (error) {
    console.error("Product update error:", error);
    return Response.json({ message: "No se pudo actualizar el producto." }, { status: 503 });
  }
}

export async function GET(_request: Request, { params }: RouteContext) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  const { idproducto } = await params;
  try {
    const products = await readJsonEntity<ProductRecord[]>("productos.json", async () => []);
    if (!products.some((item) => item.idproducto === idproducto)) {
      return Response.json({ message: "Producto no encontrado." }, { status: 404 });
    }

    const references = await getProductReferences(idproducto);
    return Response.json({ references });
  } catch (error) {
    console.error("Product references read error:", error);
    return Response.json({ message: "No se pudieron consultar las referencias del producto." }, { status: 503 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  const { idproducto } = await params;
  try {
    const items = await readJsonEntity<ProductRecord[]>("productos.json", async () => []);
    if (!items.some((item) => item.idproducto === idproducto)) {
      return Response.json({ message: "Producto no encontrado." }, { status: 404 });
    }

    const references = await getProductReferences(idproducto);
    if (references.budgets.length || references.workOrders.length || references.stock.length) {
      return Response.json({
        message: "No se puede eliminar el producto porque está utilizado en presupuestos, órdenes de trabajo o en el stock.",
        references,
      }, { status: 409 });
    }

    await writeJsonEntity("productos.json", items.filter((item) => item.idproducto !== idproducto));
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Product delete error:", error);
    return Response.json({ message: "No se pudo eliminar el producto." }, { status: 503 });
  }
}
import { randomUUID } from "node:crypto";
import { getAdminSessionUser } from "@/lib/session";
import { readJsonEntity, writeJsonEntity } from "@/lib/drive-json-store";
import type { BudgetRecord, ClientRecord } from "@/lib/budgets";
import { buildBudgetLines, parseBudget } from "@/lib/budgets-api";
import { persistBudgetApproval } from "@/lib/budget-approval";

export async function GET() {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  try {
    const items = await readJsonEntity<BudgetRecord[]>("presupuestos.json", async () => []);
    return Response.json({ items });
  } catch (error) {
    console.error("Budgets read error:", error);
    return Response.json({ message: "No se pudo leer presupuestos.json." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ message: "El cuerpo de la solicitud no es válido." }, { status: 400 });
  }

  const input = parseBudget(payload);
  if (!input) return Response.json({ message: "Completá cliente, descripción, fecha y al menos un producto o servicio con cantidad válida." }, { status: 400 });
  const approvalBody = payload as Record<string, unknown>;
  const shouldApprove = input.estado === "aceptado";
  if (shouldApprove && input.productos.length > 0 && typeof approvalBody.usar_stock !== "boolean") {
    return Response.json({ message: "Confirmá si querés usar productos del stock antes de aprobar el presupuesto." }, { status: 400 });
  }

  try {
    const clients = await readJsonEntity<ClientRecord[]>("clientes.json", async () => []);
    const client = clients.find((candidate) => candidate.idclientes === input.idclientes);
    if (!client) {
      return Response.json({ message: "El cliente seleccionado no existe." }, { status: 400 });
    }
    const lines = await buildBudgetLines(input);
    if (!lines) return Response.json({ message: "Uno de los productos o servicios seleccionados ya no existe." }, { status: 400 });

    const items = await readJsonEntity<BudgetRecord[]>("presupuestos.json", async () => []);
    const total = [...lines.productos, ...lines.servicios].reduce((sum, item) => sum + item.valor_total, 0);
    const budget: BudgetRecord = {
      idpresupuesto: randomUUID(),
      idclientes: input.idclientes,
      descripcion: input.descripcion,
      fecha: input.fecha,
      productos: lines.productos,
      servicios: lines.servicios,
      total: Math.round(total * 100) / 100,
      estado: input.estado ?? "borrador",
      ...(input.vigente_hasta ? { vigente_hasta: input.vigente_hasta } : {}),
      fecha_modificacion: new Date().toISOString(),
      usuario_modificacion: admin.idusuario,
    };
    const nextBudgets = [...items, budget];
    if (budget.estado === "aceptado") {
      const approval = await persistBudgetApproval({
        previousBudgets: items,
        nextBudgets,
        budget,
        userId: admin.idusuario,
        clientAddress: client.direccion ?? "",
        usarStock: approvalBody.usar_stock === true,
      });
      return Response.json({ budget, ...approval }, { status: 201 });
    }

    await writeJsonEntity("presupuestos.json", nextBudgets);
    return Response.json({ budget }, { status: 201 });
  } catch (error) {
    console.error("Budget create error:", error);
    return Response.json({ message: "No se pudo guardar el presupuesto. Verificá el inventario antes de reintentar." }, { status: 503 });
  }
}
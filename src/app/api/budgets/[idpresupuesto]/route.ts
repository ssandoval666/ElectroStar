import { getAdminSessionUser } from "@/lib/session";
import { readJsonEntity, writeJsonEntity } from "@/lib/drive-json-store";
import type { BudgetRecord, ClientRecord } from "@/lib/budgets";
import { createBudgetUpdate } from "@/lib/budgets-api";
import { persistBudgetApproval } from "@/lib/budget-approval";

type RouteContext = { params: Promise<{ idpresupuesto: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ message: "El cuerpo de la solicitud no es válido." }, { status: 400 });
  }

  const { idpresupuesto } = await params;
  try {
    const { input, lines } = await createBudgetUpdate(payload);
    if (!input) return Response.json({ message: "Completá cliente, descripción, fecha y al menos un producto o servicio con cantidad válida." }, { status: 400 });
    if (!lines) return Response.json({ message: "Uno de los productos o servicios seleccionados ya no existe." }, { status: 400 });
    const updateBody = payload as Record<string, unknown>;

    const clients = await readJsonEntity<ClientRecord[]>("clientes.json", async () => []);
    const client = clients.find((candidate) => candidate.idclientes === input.idclientes);
    if (!client) {
      return Response.json({ message: "El cliente seleccionado no existe." }, { status: 400 });
    }

    const budgets = await readJsonEntity<BudgetRecord[]>("presupuestos.json", async () => []);
    const index = budgets.findIndex((budget) => budget.idpresupuesto === idpresupuesto);
    if (index < 0) return Response.json({ message: "Presupuesto no encontrado." }, { status: 404 });
    if (budgets[index].estado === "aceptado") {
      return Response.json({ message: "Un presupuesto aceptado no se puede modificar; creá uno nuevo para una revisión." }, { status: 409 });
    }
    const shouldApprove = (input.estado ?? budgets[index].estado) === "aceptado";
    if (shouldApprove && lines.productos.length > 0 && typeof updateBody.usar_stock !== "boolean") {
      return Response.json({ message: "Confirmá si querés usar productos del stock antes de aprobar el presupuesto." }, { status: 400 });
    }

    const total = [...lines.productos, ...lines.servicios].reduce((sum, item) => sum + item.valor_total, 0);
    const budget: BudgetRecord = {
      ...budgets[index],
      idclientes: input.idclientes,
      descripcion: input.descripcion,
      fecha: input.fecha,
      productos: lines.productos,
      servicios: lines.servicios,
      total: Math.round(total * 100) / 100,
      estado: input.estado ?? budgets[index].estado ?? "borrador",
      ...(input.vigente_hasta !== undefined
        ? input.vigente_hasta ? { vigente_hasta: input.vigente_hasta } : {}
        : budgets[index].vigente_hasta ? { vigente_hasta: budgets[index].vigente_hasta } : {}),
      fecha_modificacion: new Date().toISOString(),
      usuario_modificacion: admin.idusuario,
    };
    const nextBudgets = [...budgets];
    nextBudgets[index] = budget;
    if (budget.estado === "aceptado") {
      const approval = await persistBudgetApproval({
        previousBudgets: budgets,
        nextBudgets,
        budget,
        userId: admin.idusuario,
        clientAddress: client.direccion ?? "",
        usarStock: updateBody.usar_stock === true,
      });
      return Response.json({ budget, ...approval });
    }

    await writeJsonEntity("presupuestos.json", nextBudgets);
    return Response.json({ budget });
  } catch (error) {
    console.error("Budget update error:", error);
    return Response.json({ message: "No se pudo actualizar el presupuesto. Verificá el inventario antes de reintentar." }, { status: 503 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const admin = await getAdminSessionUser();
  if (!admin) return Response.json({ message: "No autorizado." }, { status: 403 });

  try {
    const { idpresupuesto } = await params;
    const budgets = await readJsonEntity<BudgetRecord[]>("presupuestos.json", async () => []);
    const workOrders = await readJsonEntity<{ idpresupuesto: string }[]>("ordenes-trabajo.json", async () => []);
    if (workOrders.some((workOrder) => workOrder.idpresupuesto === idpresupuesto)) {
      return Response.json({ message: "No se puede eliminar un presupuesto con una orden de trabajo asociada." }, { status: 409 });
    }
    const remaining = budgets.filter((budget) => budget.idpresupuesto !== idpresupuesto);
    if (remaining.length === budgets.length) return Response.json({ message: "Presupuesto no encontrado." }, { status: 404 });
    await writeJsonEntity("presupuestos.json", remaining);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Budget delete error:", error);
    return Response.json({ message: "No se pudo eliminar el presupuesto." }, { status: 503 });
  }
}
import { readJsonEntity, writeJsonEntity } from "@/lib/drive-json-store";
import type { BudgetRecord } from "@/lib/budgets";
import { withStockMutationLock, type StockRecord } from "@/lib/stock";
import { createWorkOrderForBudget, type WorkOrder, type WorkOrderStockUsage } from "@/lib/work-orders";

export type StockShortage = {
  idproducto: string;
  descripcion: string;
  solicitada: number;
  disponible: number;
  descontada: number;
  faltante: number;
};

type ApprovalResult = {
  stockDeducted: boolean;
  stockWarnings: StockShortage[];
};

export type PersistBudgetApprovalInput = {
  previousBudgets: BudgetRecord[];
  nextBudgets: BudgetRecord[];
  budget: BudgetRecord;
  userId: string;
  clientAddress: string;
  usarStock: boolean;
};

function getProductRequirements(products: BudgetRecord["productos"]) {
  const requirements = new Map<string, { descripcion: string; cantidad: number }>();
  for (const product of products) {
    const requirement = requirements.get(product.idproducto);
    if (requirement) requirement.cantidad += product.cantidad;
    else requirements.set(product.idproducto, {
      descripcion: product.descripcion_producto,
      cantidad: product.cantidad,
    });
  }
  return requirements;
}

async function persistBudgetApprovalUnlocked({
  previousBudgets,
  nextBudgets,
  budget,
  userId,
  clientAddress,
  usarStock,
}: PersistBudgetApprovalInput): Promise<ApprovalResult> {
  const [stock, workOrders] = await Promise.all([
    usarStock
      ? readJsonEntity<StockRecord[]>("stock.json", async () => [])
      : Promise.resolve([] as StockRecord[]),
    readJsonEntity<WorkOrder[]>("ordenes-trabajo.json", async () => []),
  ]);
  const existingOrder = workOrders.find((workOrder) => workOrder.idpresupuesto === budget.idpresupuesto);
  if (existingOrder) {
    await writeJsonEntity("presupuestos.json", nextBudgets);
    return { stockDeducted: false, stockWarnings: [] };
  }

  const stockByProduct = new Map(stock.map((item) => [item.idproducto, item]));
  if (usarStock) {
    const seenProductIds = new Set<string>();
    for (const item of stock) {
      if (!item.idproducto || !Number.isFinite(item.cantidad) || item.cantidad < 0 || seenProductIds.has(item.idproducto)) {
        throw new Error("El inventario contiene cantidades o productos duplicados inválidos.");
      }
      seenProductIds.add(item.idproducto);
    }
  }
  const quantitiesByProduct: Record<string, number> = {};
  const stockWarnings: StockShortage[] = [];
  let stockDeducted = false;
  const requirements = getProductRequirements(budget.productos);

  if (usarStock) {
    for (const [idproducto, requirement] of requirements) {
      const available = stockByProduct.get(idproducto)?.cantidad ?? 0;
      if (!Number.isFinite(available) || available < 0) {
        throw new Error(`La cantidad de stock guardada para ${requirement.descripcion} no es válida.`);
      }
      const discounted = Math.min(available, requirement.cantidad);
      quantitiesByProduct[idproducto] = discounted;
      stockDeducted ||= discounted > 0;
      const missing = Math.max(0, requirement.cantidad - discounted);
      if (missing > 0) {
        stockWarnings.push({
          idproducto,
          descripcion: requirement.descripcion,
          solicitada: requirement.cantidad,
          disponible: available,
          descontada: discounted,
          faltante: missing,
        });
      }
    }
  }

  const now = new Date().toISOString();
  const updatedStock = stock.map((item) => {
    const discounted = quantitiesByProduct[item.idproducto] ?? 0;
    return discounted > 0
      ? {
        ...item,
        cantidad: Math.max(0, item.cantidad - discounted),
        fecha_modificacion: now,
        usuario_modificacion: userId,
      }
      : item;
  });
  const stockUsage: WorkOrderStockUsage = { usarStock, cantidadesPorProducto: quantitiesByProduct };
  const newWorkOrder = createWorkOrderForBudget(budget, userId, clientAddress, stockUsage);

  let stockWriteAttempted = false;
  let workOrdersWriteAttempted = false;
  let budgetsWriteAttempted = false;
  try {
    if (stockDeducted) {
      stockWriteAttempted = true;
      await writeJsonEntity("stock.json", updatedStock);
    }
    workOrdersWriteAttempted = true;
    await writeJsonEntity("ordenes-trabajo.json", [...workOrders, newWorkOrder]);
    budgetsWriteAttempted = true;
    await writeJsonEntity("presupuestos.json", nextBudgets);
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    if (budgetsWriteAttempted) {
      try {
        await writeJsonEntity("presupuestos.json", previousBudgets);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (workOrdersWriteAttempted) {
      try {
        await writeJsonEntity("ordenes-trabajo.json", workOrders);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (stockWriteAttempted) {
      try {
        await writeJsonEntity("stock.json", stock);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) {
      console.error("Budget approval rollback errors:", rollbackErrors);
      throw new Error("La aprobación falló y no se pudieron revertir todos los cambios. Verificá el presupuesto, la orden y el stock antes de reintentar.");
    }
    throw error;
  }

  return { stockDeducted, stockWarnings };
}

export function persistBudgetApproval(input: PersistBudgetApprovalInput) {
  return withStockMutationLock(() => persistBudgetApprovalUnlocked(input));
}

export type StockRecord = {
  idproducto: string;
  cantidad: number;
  fecha_modificacion: string;
  usuario_modificacion: string;
};

let pendingStockMutation: Promise<void> = Promise.resolve();

export async function withStockMutationLock<T>(operation: () => Promise<T>): Promise<T> {
  const pendingOperation = pendingStockMutation.then(operation, operation);
  pendingStockMutation = pendingOperation.then(() => undefined, () => undefined);
  return pendingOperation;
}

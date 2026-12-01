type ProductSkuRecord = {
  idproducto: string;
  sku?: string;
};

export function normalizeProductSku(sku: string) {
  return sku.trim().toUpperCase();
}

export function hasDuplicateProductSku(
  products: readonly ProductSkuRecord[],
  sku: string,
  excludeProductId?: string,
) {
  const normalizedSku = normalizeProductSku(sku);
  if (!normalizedSku) return false;

  return products.some((product) =>
    product.idproducto !== excludeProductId &&
    typeof product.sku === "string" &&
    normalizeProductSku(product.sku) === normalizedSku
  );
}

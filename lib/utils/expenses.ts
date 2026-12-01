/**
 * Helpers puros de gastos extra de proyecto, compartidos por la creación de la
 * factura (server) y su preview (cliente) para que ambos generen la misma línea.
 */

/**
 * Convierte el monto de un gasto a la moneda de la factura. `usdRate` = ARS por
 * USD. Misma moneda → sin conversión.
 */
export function convertExpenseAmount(
    amount: number,
    from: string,
    to: string,
    usdRate: number
): number {
    if (from === to) return Number(amount.toFixed(2));
    if (!(usdRate > 0)) throw new Error("Falta el tipo de cambio para convertir el gasto.");
    if (from === "ARS" && to === "USD") return Number((amount / usdRate).toFixed(2));
    if (from === "USD" && to === "ARS") return Number((amount * usdRate).toFixed(2));
    throw new Error(`No se puede convertir un gasto de ${from} a ${to}.`);
}

/**
 * Cantidad, precio unitario y subtotal de la línea de un gasto/cargo.
 * Un abono de precio fijo en USD facturado en ARS va como
 * "cantidad = USD, precio unitario = cotización" (p. ej. 800 × 1.630), que es
 * como lo pide el cliente. El resto: 1 × monto convertido.
 */
export function expenseLineQuantities(
    amount: number,
    from: string,
    to: string,
    usdRate: number,
    isFixedFee = false
): { quantity: number; rate: number; amount: number } {
    if (isFixedFee && from === "USD" && to === "ARS") {
        if (!(usdRate > 0)) throw new Error("Falta el tipo de cambio para convertir el abono.");
        const quantity = Number(amount.toFixed(2));
        const rate = Number(usdRate.toFixed(2));
        return { quantity, rate, amount: Number((quantity * rate).toFixed(2)) };
    }
    const converted = convertExpenseAmount(amount, from, to, usdRate);
    return { quantity: 1, rate: converted, amount: converted };
}

/**
 * dd/MM/yyyy de una columna DATE. Prisma la trae como medianoche UTC: formatear
 * con la zona local la correría un día en Argentina (UTC-3).
 */
export function formatExpenseDate(date: Date | string): string {
    const [y, m, d] = new Date(date).toISOString().slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
}

/**
 * Texto de la línea de la factura: proyecto, qué se compró y cuándo.
 * En un proyecto de precio fijo (abono) el cargo es el servicio mismo: va sin
 * "Gasto" ni fecha de compra, p. ej. "Asesoría Mensual: Servicios Octubre 2026".
 */
export function buildExpenseDescription(expense: {
    description: string;
    expense_date: Date | string;
    projectName?: string | null;
    isFixedFee?: boolean;
}): string {
    if (expense.isFixedFee) {
        const prefix = expense.projectName ? `${expense.projectName}: ` : "";
        return `${prefix}${expense.description.trim()}`;
    }
    const project = expense.projectName ? ` — ${expense.projectName}` : "";
    return `Gasto${project}: ${expense.description.trim()} (${formatExpenseDate(expense.expense_date)})`;
}

/** Nombre de archivo apto para una key de Storage (sin acentos ni espacios). */
export function safeStorageFileName(fileName: string): string {
    return (
        fileName
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-zA-Z0-9._-]+/g, "_")
            .slice(-120) || "archivo"
    );
}

/** Key del comprobante en el bucket: una carpeta por owner y por gasto. */
export function expenseStoragePath(ownerId: string, expenseId: string, uniqueId: string, fileName: string): string {
    return `${ownerId}/${expenseId}/${uniqueId}-${safeStorageFileName(fileName)}`;
}

/**
 * Estado del gasto frente al cliente: no se refactura · pendiente de facturar · facturado sin
 * cobrar · cobrado (la factura que lo incluye está pagada).
 */
export type ExpenseBillingStatus = "not_billable" | "pending" | "invoiced" | "paid";

/** Filtro por estado: los de ExpenseBillingStatus, 'billed' (invoiced + paid) o 'all'. */
export type ExpenseStatusFilter = ExpenseBillingStatus | "billed" | "all";

export function expenseBillingStatus(e: {
    billable: boolean;
    invoice_id: string | null;
    invoice_status: string | null;
}): ExpenseBillingStatus {
    if (e.invoice_id) return e.invoice_status === "paid" ? "paid" : "invoiced";
    return e.billable ? "pending" : "not_billable";
}

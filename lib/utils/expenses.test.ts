import { describe, it, expect } from "vitest";
import {
    buildExpenseDescription,
    convertExpenseAmount,
    expenseBillingStatus,
    expenseLineQuantities,
    expenseStoragePath,
    formatExpenseDate,
    safeStorageFileName,
} from "./expenses";

describe("expenseLineQuantities", () => {
    it("abono en USD facturado en ARS: cantidad = USD, precio = cotización", () => {
        expect(expenseLineQuantities(800, "USD", "ARS", 1630, true))
            .toEqual({ quantity: 800, rate: 1630, amount: 1304000 });
    });

    it("un gasto común va como 1 × monto convertido", () => {
        expect(expenseLineQuantities(100, "USD", "ARS", 1630, false))
            .toEqual({ quantity: 1, rate: 163000, amount: 163000 });
        expect(expenseLineQuantities(139990, "ARS", "ARS", 1630, false))
            .toEqual({ quantity: 1, rate: 139990, amount: 139990 });
    });

    it("abono en la misma moneda: 1 × monto", () => {
        expect(expenseLineQuantities(800, "USD", "USD", 1630, true))
            .toEqual({ quantity: 1, rate: 800, amount: 800 });
    });
});

describe("convertExpenseAmount", () => {
    it("misma moneda: no convierte", () => {
        expect(convertExpenseAmount(139990, "ARS", "ARS", 1500)).toBe(139990);
    });

    it("ARS → USD divide por el tipo de cambio", () => {
        expect(convertExpenseAmount(139990, "ARS", "USD", 1500)).toBe(93.33);
    });

    it("USD → ARS multiplica por el tipo de cambio", () => {
        expect(convertExpenseAmount(100, "USD", "ARS", 1510)).toBe(151000);
    });

    it("sin tipo de cambio no inventa un monto", () => {
        expect(() => convertExpenseAmount(100, "USD", "ARS", 0)).toThrow();
    });
});

describe("formatExpenseDate", () => {
    it("no corre la fecha un día por la zona horaria", () => {
        expect(formatExpenseDate(new Date("2026-10-24T00:00:00.000Z"))).toBe("24/10/2026");
    });
});

describe("buildExpenseDescription", () => {
    it("incluye proyecto, descripción y fecha", () => {
        expect(
            buildExpenseDescription({
                description: " Conversor serial (HF2211A) ",
                expense_date: "2026-10-24T00:00:00.000Z",
                projectName: "Medidor de Potencia",
            })
        ).toBe("Gasto — Medidor de Potencia: Conversor serial (HF2211A) (24/10/2026)");
    });

    it("en un abono de precio fijo va sin 'Gasto' ni fecha", () => {
        expect(
            buildExpenseDescription({
                description: " Servicios Octubre 2026 ",
                expense_date: "2026-10-31T00:00:00.000Z",
                projectName: "Asesoría Mensual",
                isFixedFee: true,
            })
        ).toBe("Asesoría Mensual: Servicios Octubre 2026");
    });
});

describe("safeStorageFileName", () => {
    it("saca acentos, espacios y barras", () => {
        expect(safeStorageFileName("Factura Mercado Libre ñandú/../x.pdf")).toBe("Factura_Mercado_Libre_nandu_.._x.pdf");
    });

    it("nunca queda vacío", () => {
        expect(safeStorageFileName("")).toBe("archivo");
    });
});

describe("expenseStoragePath", () => {
    it("arma owner/gasto/id-nombre", () => {
        expect(expenseStoragePath("o1", "e1", "u1", "foto 1.jpg")).toBe("o1/e1/u1-foto_1.jpg");
    });
});

describe("expenseBillingStatus", () => {
    it("sin factura: pendiente si se refactura, si no 'no facturable'", () => {
        expect(expenseBillingStatus({ billable: true, invoice_id: null, invoice_status: null })).toBe("pending");
        expect(expenseBillingStatus({ billable: false, invoice_id: null, invoice_status: null })).toBe("not_billable");
    });

    it("con factura: cobrado solo si la factura está pagada", () => {
        expect(expenseBillingStatus({ billable: true, invoice_id: "i", invoice_status: "paid" })).toBe("paid");
        expect(expenseBillingStatus({ billable: true, invoice_id: "i", invoice_status: "sent" })).toBe("invoiced");
        expect(expenseBillingStatus({ billable: true, invoice_id: "i", invoice_status: "partial" })).toBe("invoiced");
    });
});

/**
 * RG 5616 — Condición frente al IVA del receptor (campo `CondicionIVAReceptorId`
 * del wsfe, obligatorio). Se deduce del texto libre `clients.tax_condition`.
 * Códigos según la tabla de ARCA (FEParamGetCondicionIvaReceptor).
 */
export function condicionIvaReceptorId(taxCondition: string | null | undefined): number {
    const v = (taxCondition ?? "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .trim();
    if (!v) return 5; // sin dato: Consumidor Final
    if (v.includes("monotributista social")) return 13;
    if (v.includes("trabajador independiente promovido")) return 16;
    if (v.includes("monotribut")) return 6;
    if (v.includes("no alcanzado")) return 15;
    if (v.includes("liberado")) return 10;
    if (v.includes("exento")) return 4;
    if (v.includes("no categorizado")) return 7;
    if (v.includes("proveedor del exterior")) return 8;
    if (v.includes("exterior")) return 9;
    if (v.includes("consumidor final")) return 5;
    if (v.includes("inscripto") || v === "ri") return 1;
    return 5;
}

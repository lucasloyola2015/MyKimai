import { describe, it, expect } from "vitest";
import { condicionIvaReceptorId } from "./afip-receptor";

describe("condicionIvaReceptorId (RG 5616)", () => {
    it.each([
        ["IVA Responsable Inscripto", 1],
        ["Responsable Inscripto", 1],
        ["RI", 1],
        ["IVA Sujeto Exento", 4],
        ["Exento", 4],
        ["Consumidor Final", 5],
        ["Responsable Monotributo", 6],
        ["Monotributista", 6],
        ["Monotributista Social", 13],
        ["Cliente del Exterior", 9],
        ["IVA No Alcanzado", 15],
    ])("%s → %i", (texto, id) => {
        expect(condicionIvaReceptorId(texto)).toBe(id);
    });

    it("sin dato es Consumidor Final", () => {
        expect(condicionIvaReceptorId(null)).toBe(5);
        expect(condicionIvaReceptorId("  ")).toBe(5);
    });
});

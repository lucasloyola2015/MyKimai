import { describe, it, expect } from "vitest";
import { servicePeriod, toAfipDate, toDisplayDate } from "./invoice-period";

describe("servicePeriod", () => {
    it("un abono cubre el mes completo de su cargo", () => {
        expect(servicePeriod({ fixedFeeDates: [new Date("2026-10-31T00:00:00.000Z")] }))
            .toEqual({ from: "2026-10-01", to: "2026-10-31" });
        expect(servicePeriod({ fixedFeeDates: ["2028-02-10"] }))
            .toEqual({ from: "2028-02-01", to: "2028-02-29" });
    });

    it("las horas usan el día argentino, no el UTC", () => {
        // 02/11 01:30 UTC = 01/11 22:30 en Argentina
        expect(servicePeriod({
            entries: [
                { start_time: "2026-11-02T01:30:00.000Z", end_time: "2026-11-02T02:30:00.000Z" },
                { start_time: "2026-11-20T13:00:00.000Z", end_time: null },
            ],
        })).toEqual({ from: "2026-11-01", to: "2026-11-20" });
    });

    it("combina horas y abono", () => {
        expect(servicePeriod({
            entries: [{ start_time: "2026-11-05T13:00:00.000Z" }],
            fixedFeeDates: ["2026-10-31"],
        })).toEqual({ from: "2026-10-01", to: "2026-11-05" });
    });

    it("sin horas ni abono no hay período", () => {
        expect(servicePeriod({})).toBeNull();
    });

    it("formatos", () => {
        expect(toAfipDate("2026-10-01")).toBe("20261001");
        expect(toDisplayDate("2026-10-31")).toBe("31/10/2026");
    });
});

/**
 * Período del servicio facturado ("Período Facturado Desde / Hasta" del PDF y
 * FchServDesde / FchServHasta del wsfe).
 *
 * - Horas: del inicio de la primera al fin de la última, en día argentino.
 * - Cargos de un proyecto de precio fijo (abono): cubren el mes completo de
 *   su fecha (un cargo del 31/10 factura del 01/10 al 31/10).
 * - Los gastos refacturados (compras) no definen período.
 *
 * Devuelve fechas YYYY-MM-DD, o null si la factura no tiene ni horas ni abono.
 */
export interface ServicePeriod {
    from: string;
    to: string;
}

const AR_DAY = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

/** Instante (timestamp) → día en Argentina, YYYY-MM-DD. */
function arDay(d: Date | string): string {
    return AR_DAY.format(new Date(d));
}

/** Columna DATE (medianoche UTC) o "YYYY-MM-DD" → primer y último día de su mes. */
function monthOf(d: Date | string): ServicePeriod {
    const iso = typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
    const [y, m] = iso.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, "0");
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

export function servicePeriod(input: {
    entries?: Array<{ start_time: Date | string; end_time?: Date | string | null }>;
    fixedFeeDates?: Array<Date | string>;
}): ServicePeriod | null {
    const ranges: ServicePeriod[] = [];
    for (const e of input.entries ?? []) {
        ranges.push({ from: arDay(e.start_time), to: arDay(e.end_time ?? e.start_time) });
    }
    for (const d of input.fixedFeeDates ?? []) {
        ranges.push(monthOf(d));
    }
    if (ranges.length === 0) return null;
    return {
        from: ranges.reduce((min, r) => (r.from < min ? r.from : min), ranges[0].from),
        to: ranges.reduce((max, r) => (r.to > max ? r.to : max), ranges[0].to),
    };
}

/** YYYY-MM-DD → YYYYMMDD (formato wsfe). */
export function toAfipDate(day: string): string {
    return day.replace(/-/g, "");
}

/** YYYY-MM-DD → dd/MM/yyyy (formato del PDF). */
export function toDisplayDate(day: string): string {
    const [y, m, d] = day.split("-");
    return `${d}/${m}/${y}`;
}

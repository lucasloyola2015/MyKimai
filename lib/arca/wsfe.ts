import { soapCall, tagValue, tagValues, unescapeXml, escapeXml } from "./soap";
import type { AccessTicket } from "./wsaa";

/**
 * WSFEv1 — Factura electrónica (comprobantes A/B/C) directo contra ARCA.
 * Solo lo que usa MyKimai: último comprobante autorizado y pedido de CAE.
 */

const WSFE_URL = {
    production: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
    testing: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
};
const NS = "http://ar.gov.afip.dif.FEV1/";

export interface WsfeAuth {
    ticket: AccessTicket;
    cuit: string;
    production: boolean;
}

/** Comprobante a autorizar (mismos nombres que el wsfe). */
export interface VoucherRequest {
    PtoVta: number;
    CbteTipo: number;
    Concepto: number;
    DocTipo: number;
    DocNro: string | number;
    CbteDesde: number;
    CbteHasta: number;
    CbteFch: string;
    ImpTotal: number;
    ImpTotConc: number;
    ImpNeto: number;
    ImpOpEx: number;
    ImpTrib: number;
    ImpIVA: number;
    FchServDesde?: string;
    FchServHasta?: string;
    FchVtoPago?: string;
    MonId: string;
    MonCotiz: number;
    CondicionIVAReceptorId: number;
    CbtesAsoc?: Array<{ Tipo: number; PtoVta: number; Nro: number; Cuit?: string; CbteFch?: string }>;
}

export interface VoucherResult {
    CAE: string;
    CAE_FchVto: string;
    observaciones: string[];
}

export class WsfeError extends Error {
    constructor(message: string, public errors: string[] = []) {
        super(message);
        this.name = "WsfeError";
    }
}

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

function authXml(a: WsfeAuth): string {
    return (
        `<ar:Auth><ar:Token>${escapeXml(a.ticket.token)}</ar:Token>` +
        `<ar:Sign>${escapeXml(a.ticket.sign)}</ar:Sign>` +
        `<ar:Cuit>${a.cuit}</ar:Cuit></ar:Auth>`
    );
}

/** Errores (<Err>) y observaciones (<Obs>) de una respuesta, como "código: mensaje". */
function messages(xml: string, tag: "Err" | "Obs"): string[] {
    return tagValues(xml, tag).map(
        (e) => `${tagValue(e, "Code") ?? "?"}: ${unescapeXml(tagValue(e, "Msg") ?? "")}`
    );
}

/** Cuerpo de FECAESolicitar. El orden de los elementos respeta el XSD del wsfe. */
export function buildCaeRequestXml(auth: WsfeAuth, v: VoucherRequest): string {
    const opt = (name: string, value: string | undefined) =>
        value ? `<ar:${name}>${value}</ar:${name}>` : "";
    const asoc = v.CbtesAsoc?.length
        ? `<ar:CbtesAsoc>${v.CbtesAsoc.map(
              (c) =>
                  `<ar:CbteAsoc><ar:Tipo>${c.Tipo}</ar:Tipo><ar:PtoVta>${c.PtoVta}</ar:PtoVta>` +
                  `<ar:Nro>${c.Nro}</ar:Nro>${opt("Cuit", c.Cuit)}${opt("CbteFch", c.CbteFch)}</ar:CbteAsoc>`
          ).join("")}</ar:CbtesAsoc>`
        : "";
    return (
        `<ar:FECAESolicitar xmlns:ar="${NS}">${authXml(auth)}<ar:FeCAEReq>` +
        `<ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${v.PtoVta}</ar:PtoVta>` +
        `<ar:CbteTipo>${v.CbteTipo}</ar:CbteTipo></ar:FeCabReq>` +
        `<ar:FeDetReq><ar:FECAEDetRequest>` +
        `<ar:Concepto>${v.Concepto}</ar:Concepto>` +
        `<ar:DocTipo>${v.DocTipo}</ar:DocTipo>` +
        `<ar:DocNro>${String(v.DocNro).replace(/\D/g, "")}</ar:DocNro>` +
        `<ar:CbteDesde>${v.CbteDesde}</ar:CbteDesde>` +
        `<ar:CbteHasta>${v.CbteHasta}</ar:CbteHasta>` +
        `<ar:CbteFch>${v.CbteFch}</ar:CbteFch>` +
        `<ar:ImpTotal>${money(v.ImpTotal)}</ar:ImpTotal>` +
        `<ar:ImpTotConc>${money(v.ImpTotConc)}</ar:ImpTotConc>` +
        `<ar:ImpNeto>${money(v.ImpNeto)}</ar:ImpNeto>` +
        `<ar:ImpOpEx>${money(v.ImpOpEx)}</ar:ImpOpEx>` +
        `<ar:ImpTrib>${money(v.ImpTrib)}</ar:ImpTrib>` +
        `<ar:ImpIVA>${money(v.ImpIVA)}</ar:ImpIVA>` +
        opt("FchServDesde", v.FchServDesde) +
        opt("FchServHasta", v.FchServHasta) +
        opt("FchVtoPago", v.FchVtoPago) +
        `<ar:MonId>${v.MonId}</ar:MonId>` +
        `<ar:MonCotiz>${v.MonCotiz}</ar:MonCotiz>` +
        `<ar:CondicionIVAReceptorId>${v.CondicionIVAReceptorId}</ar:CondicionIVAReceptorId>` +
        asoc +
        `</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq></ar:FECAESolicitar>`
    );
}

/** Interpreta la respuesta de FECAESolicitar: CAE si fue aprobado, error si no. */
export function parseCaeResponse(xml: string): VoucherResult {
    const det = tagValue(xml, "FECAEDetResponse") ?? "";
    const resultado = tagValue(det, "Resultado") ?? tagValue(xml, "Resultado");
    const errors = messages(xml, "Err");
    const obs = messages(det, "Obs");
    const cae = tagValue(det, "CAE");
    const vto = tagValue(det, "CAEFchVto");
    if (resultado !== "A" || !cae || !vto) {
        const detail = [...errors, ...obs].join(" | ") || "sin detalle";
        throw new WsfeError(`ARCA rechazó el comprobante (resultado ${resultado ?? "?"}): ${detail}`, [
            ...errors,
            ...obs,
        ]);
    }
    return { CAE: cae, CAE_FchVto: vto, observaciones: obs };
}

export async function getLastVoucher(auth: WsfeAuth, ptoVta: number, cbteTipo: number): Promise<number> {
    const body =
        `<ar:FECompUltimoAutorizado xmlns:ar="${NS}">${authXml(auth)}` +
        `<ar:PtoVta>${ptoVta}</ar:PtoVta><ar:CbteTipo>${cbteTipo}</ar:CbteTipo>` +
        `</ar:FECompUltimoAutorizado>`;
    const xml = await soapCall(
        auth.production ? WSFE_URL.production : WSFE_URL.testing,
        `${NS}FECompUltimoAutorizado`,
        body
    );
    const errors = messages(xml, "Err");
    if (errors.length) throw new WsfeError(`ARCA: ${errors.join(" | ")}`, errors);
    const nro = tagValue(xml, "CbteNro");
    if (nro === null) throw new WsfeError("ARCA: respuesta sin CbteNro");
    return Number(nro);
}

export async function requestCae(auth: WsfeAuth, voucher: VoucherRequest): Promise<VoucherResult> {
    const xml = await soapCall(
        auth.production ? WSFE_URL.production : WSFE_URL.testing,
        `${NS}FECAESolicitar`,
        buildCaeRequestXml(auth, voucher)
    );
    return parseCaeResponse(xml);
}

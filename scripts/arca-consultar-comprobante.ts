/**
 * Consulta en ARCA (FECompConsultar, solo lectura) un comprobante tal como
 * quedó registrado: CAE, fechas, importes y receptor.
 *
 *   npx tsx scripts/arca-consultar-comprobante.ts <ptoVta> <cbteTipo> <cbteNro>
 */
import fs from "fs";

for (const l of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

async function main() {
    const [ptoVta, cbteTipo, cbteNro] = process.argv.slice(2).map(Number);
    const { getAccessTicket } = await import("../lib/arca/wsaa");
    const { soapCall, tagValue, tagValues } = await import("../lib/arca/soap");
    const cuit = process.env.AFIP_CUIT!.replace(/\D/g, "");
    const production = process.env.AFIP_PRODUCTION === "true";
    const certPem = fs.readFileSync("certs/mykimai-prod.crt", "utf8");
    const keyPem = fs.readFileSync("certs/mykimai-prod.key", "utf8");
    const ticket = await getAccessTicket("wsfe", { cuit, certPem, keyPem, production });
    const NS = "http://ar.gov.afip.dif.FEV1/";
    const body =
        `<ar:FECompConsultar xmlns:ar="${NS}"><ar:Auth><ar:Token>${ticket.token}</ar:Token>` +
        `<ar:Sign>${ticket.sign}</ar:Sign><ar:Cuit>${cuit}</ar:Cuit></ar:Auth>` +
        `<ar:FeCompConsReq><ar:CbteTipo>${cbteTipo}</ar:CbteTipo><ar:CbteNro>${cbteNro}</ar:CbteNro>` +
        `<ar:PtoVta>${ptoVta}</ar:PtoVta></ar:FeCompConsReq></ar:FECompConsultar>`;
    const xml = await soapCall(
        production ? "https://servicios1.afip.gov.ar/wsfev1/service.asmx" : "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
        `${NS}FECompConsultar`,
        body
    );
    const errs = tagValues(xml, "Err");
    if (errs.length) throw new Error(errs.join(" | "));
    const g = tagValue(xml, "ResultGet") ?? "";
    const f = (n: string) => tagValue(g, n);
    console.log(JSON.stringify({
        Resultado: f("Resultado"), EmisionTipo: f("EmisionTipo"),
        CbteTipo: f("CbteTipo"), PtoVta: f("PtoVta"), CbteDesde: f("CbteDesde"),
        CbteFch: f("CbteFch"), Concepto: f("Concepto"),
        DocTipo: f("DocTipo"), DocNro: f("DocNro"), CondicionIVAReceptorId: f("CondicionIVAReceptorId"),
        ImpTotal: f("ImpTotal"), ImpNeto: f("ImpNeto"), MonId: f("MonId"),
        FchServDesde: f("FchServDesde"), FchServHasta: f("FchServHasta"), FchVtoPago: f("FchVtoPago"),
        CodAutorizacion: f("CodAutorizacion"), FchVto: f("FchVto"), FchProceso: f("FchProceso"),
    }, null, 2));
    process.exit(0);
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });

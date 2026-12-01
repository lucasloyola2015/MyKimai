import { describe, it, expect } from "vitest";
import forge from "node-forge";
import { buildTra, signTra } from "./wsaa";
import { buildCaeRequestXml, parseCaeResponse, WsfeError } from "./wsfe";
import { tagValue, unescapeXml } from "./soap";

const auth = {
    ticket: { token: "TOK", sign: "SIG&", expiresAt: new Date() },
    cuit: "23295269979",
    production: true,
};

describe("WSAA", () => {
    it("arma el TRA con servicio y ventana de tiempo", () => {
        const tra = buildTra("wsfe", new Date("2026-11-30T12:00:00.000Z"));
        expect(tra).toContain("<service>wsfe</service>");
        expect(tra).toContain("<generationTime>2026-11-30T11:50:00Z</generationTime>");
        expect(tra).toContain("<expirationTime>2026-11-30T12:10:00Z</expirationTime>");
    });

    it("firma un CMS que contiene el TRA y verifica con el certificado", () => {
        // Certificado autofirmado de prueba (no es el de ARCA)
        const keys = forge.pki.rsa.generateKeyPair(1024);
        const cert = forge.pki.createCertificate();
        cert.publicKey = keys.publicKey;
        cert.serialNumber = "01";
        cert.validity.notBefore = new Date(Date.now() - 86400000);
        cert.validity.notAfter = new Date(Date.now() + 86400000);
        cert.setSubject([{ name: "commonName", value: "test" }]);
        cert.setIssuer([{ name: "commonName", value: "test" }]);
        cert.sign(keys.privateKey, forge.md.sha256.create());

        const tra = buildTra("wsfe");
        const cms = signTra(tra, forge.pki.certificateToPem(cert), forge.pki.privateKeyToPem(keys.privateKey));
        const msg = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.decode64(cms))) as any;
        expect(msg.rawCapture.content.value[0].value).toBe(tra);
        expect(msg.certificates).toHaveLength(1);
    });
});

describe("WSFE FECAESolicitar", () => {
    const voucher = {
        PtoVta: 3, CbteTipo: 11, Concepto: 2, DocTipo: 80, DocNro: "30-71230458-4",
        CbteDesde: 1, CbteHasta: 1, CbteFch: "20261130",
        ImpTotal: 1304000, ImpTotConc: 0, ImpNeto: 1304000, ImpOpEx: 0, ImpTrib: 0, ImpIVA: 0,
        FchServDesde: "20261001", FchServHasta: "20261031", FchVtoPago: "20261215",
        MonId: "PES", MonCotiz: 1, CondicionIVAReceptorId: 1,
    };

    it("arma el detalle en el orden del XSD, con importes de 2 decimales", () => {
        const xml = buildCaeRequestXml(auth, voucher);
        expect(xml).toContain("<ar:Sign>SIG&amp;</ar:Sign>");
        expect(xml).toContain("<ar:DocNro>30712304584</ar:DocNro>");
        expect(xml).toContain("<ar:ImpTotal>1304000.00</ar:ImpTotal>");
        const order = ["Concepto", "DocTipo", "DocNro", "CbteDesde", "CbteHasta", "CbteFch", "ImpTotal",
            "ImpTotConc", "ImpNeto", "ImpOpEx", "ImpTrib", "ImpIVA", "FchServDesde", "FchServHasta",
            "FchVtoPago", "MonId", "MonCotiz", "CondicionIVAReceptorId"];
        const pos = order.map((t) => xml.indexOf(`<ar:${t}>`));
        expect(pos.every((p) => p > 0)).toBe(true);
        expect([...pos].sort((a, b) => a - b)).toEqual(pos);
        expect(xml).not.toContain("CbtesAsoc");
    });

    it("incluye los comprobantes asociados de una nota de crédito", () => {
        const xml = buildCaeRequestXml(auth, {
            ...voucher, CbteTipo: 13,
            CbtesAsoc: [{ Tipo: 11, PtoVta: 3, Nro: 1, Cuit: "23295269979" }],
        });
        expect(xml.indexOf("<ar:CondicionIVAReceptorId>")).toBeLessThan(xml.indexOf("<ar:CbtesAsoc>"));
        expect(xml).toContain("<ar:CbteAsoc><ar:Tipo>11</ar:Tipo><ar:PtoVta>3</ar:PtoVta><ar:Nro>1</ar:Nro><ar:Cuit>23295269979</ar:Cuit></ar:CbteAsoc>");
    });

    it("lee el CAE de una respuesta aprobada", () => {
        const res = `<soap:Envelope><soap:Body><FECAESolicitarResponse xmlns="http://ar.gov.afip.dif.FEV1/">
            <FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse>
            <Concepto>2</Concepto><CbteDesde>1</CbteDesde><Resultado>A</Resultado>
            <CAE>86480000000001</CAE><CAEFchVto>20261210</CAEFchVto>
            </FECAEDetResponse></FeDetResp></FECAESolicitarResult></FECAESolicitarResponse></soap:Body></soap:Envelope>`;
        expect(parseCaeResponse(res)).toEqual({ CAE: "86480000000001", CAE_FchVto: "20261210", observaciones: [] });
    });

    it("un rechazo lanza error con los códigos de ARCA", () => {
        const res = `<FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse>
            <Resultado>R</Resultado><Observaciones><Obs><Code>10242</Code><Msg>Falta CondicionIVAReceptorId</Msg></Obs></Observaciones>
            <CAE></CAE></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`;
        expect(() => parseCaeResponse(res)).toThrow(WsfeError);
        expect(() => parseCaeResponse(res)).toThrow(/10242: Falta CondicionIVAReceptorId/);
    });
});

describe("soap", () => {
    it("lee tags con prefijo y desescapa el ticket de WSAA", () => {
        const xml = `<ns1:loginCmsReturn>&lt;token&gt;T&lt;/token&gt;</ns1:loginCmsReturn>`;
        expect(unescapeXml(tagValue(xml, "loginCmsReturn")!)).toBe("<token>T</token>");
    });
});

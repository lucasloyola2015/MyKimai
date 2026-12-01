/** Utilidades SOAP mínimas para WSAA / WSFE de ARCA. */
import https from "https";

export class ArcaSoapError extends Error {
    constructor(message: string, public status?: number) {
        super(message);
        this.name = "ArcaSoapError";
    }
}

/**
 * servicios1.afip.gov.ar (WSFE) negocia TLS con una clave Diffie-Hellman chica
 * que OpenSSL 3 rechaza por defecto ("dh key too small"). Este agente baja el
 * nivel de seguridad SOLO para los hosts de ARCA; el certificado del servidor
 * se sigue validando.
 */
const arcaAgent = new https.Agent({ ciphers: "DEFAULT@SECLEVEL=1", keepAlive: false });
const ARCA_HOSTS = /(^|\.)afip\.gov\.ar$|(^|\.)arca\.gob\.ar$/;

function post(url: string, headers: Record<string, string>, body: string): Promise<{ status: number; text: string }> {
    const u = new URL(url);
    if (u.protocol !== "https:" || !ARCA_HOSTS.test(u.hostname)) {
        return Promise.reject(new ArcaSoapError(`Host no permitido para ARCA: ${u.hostname}`));
    }
    return new Promise((resolve, reject) => {
        const req = https.request(
            u,
            {
                method: "POST",
                agent: arcaAgent,
                headers: { ...headers, "Content-Length": Buffer.byteLength(body) },
                timeout: 30_000,
            },
            (res) => {
                const chunks: Buffer[] = [];
                res.on("data", (c: Buffer) => chunks.push(c));
                res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
            }
        );
        req.on("timeout", () => req.destroy(new ArcaSoapError("ARCA no respondió en 30 s")));
        req.on("error", (e) => reject(e instanceof ArcaSoapError ? e : new ArcaSoapError(`No se pudo conectar con ARCA: ${e.message}`)));
        req.end(body);
    });
}

export async function soapCall(url: string, soapAction: string, bodyXml: string): Promise<string> {
    const envelope =
        `<?xml version="1.0" encoding="UTF-8"?>` +
        `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">` +
        `<soapenv:Header/><soapenv:Body>${bodyXml}</soapenv:Body></soapenv:Envelope>`;
    const res = await post(
        url,
        { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${soapAction}"` },
        envelope
    );
    const fault = tagValue(res.text, "faultstring");
    if (fault) throw new ArcaSoapError(`ARCA: ${unescapeXml(fault)}`, res.status);
    if (res.status < 200 || res.status >= 300) throw new ArcaSoapError(`ARCA respondió HTTP ${res.status}`, res.status);
    return res.text;
}

/** Contenido del primer elemento con ese nombre local (ignora el prefijo). */
export function tagValue(xml: string, name: string): string | null {
    const m = xml.match(new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`));
    return m ? m[1] : null;
}

/** Todos los elementos con ese nombre local. */
export function tagValues(xml: string, name: string): string[] {
    const re = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, "g");
    return Array.from(xml.matchAll(re), (m) => m[1]);
}

export function unescapeXml(s: string): string {
    return s
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&");
}

export function escapeXml(s: string): string {
    return s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

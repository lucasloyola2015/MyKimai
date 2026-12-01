import forge from "node-forge";
import { prisma } from "@/lib/prisma/client";
import { soapCall, tagValue, unescapeXml } from "./soap";

/**
 * WSAA — autenticación directa con ARCA (sin intermediarios).
 *
 * Se firma un TRA (Ticket de Requerimiento de Acceso) con el certificado y la
 * clave del emisor (CMS / PKCS#7) y ARCA devuelve un TA (token + sign) válido
 * por ~12 h. ARCA NO entrega un TA nuevo mientras haya uno vigente para el
 * mismo certificado y servicio, así que el TA se guarda en la base
 * (`public.arca_access_tickets`) y se reutiliza hasta que vence.
 */

const WSAA_URL = {
    production: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    testing: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
};

export interface ArcaCredentials {
    cuit: string;
    certPem: string;
    keyPem: string;
    production: boolean;
}

export interface AccessTicket {
    token: string;
    sign: string;
    expiresAt: Date;
}

/** TRA para un servicio; ventana de ±10 min para tolerar desfasajes de reloj. */
export function buildTra(service: string, now = new Date()): string {
    const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
    const generation = new Date(now.getTime() - 10 * 60 * 1000);
    const expiration = new Date(now.getTime() + 10 * 60 * 1000);
    return (
        `<?xml version="1.0" encoding="UTF-8"?>` +
        `<loginTicketRequest version="1.0"><header>` +
        `<uniqueId>${Math.floor(now.getTime() / 1000)}</uniqueId>` +
        `<generationTime>${iso(generation)}</generationTime>` +
        `<expirationTime>${iso(expiration)}</expirationTime>` +
        `</header><service>${service}</service></loginTicketRequest>`
    );
}

/** Firma el TRA como CMS SignedData (contenido incluido) y lo devuelve en base64. */
export function signTra(tra: string, certPem: string, keyPem: string): string {
    const cert = forge.pki.certificateFromPem(certPem);
    const key = forge.pki.privateKeyFromPem(keyPem);
    const p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(tra, "utf8");
    p7.addCertificate(cert);
    p7.addSigner({
        key,
        certificate: cert,
        digestAlgorithm: forge.pki.oids.sha256,
        authenticatedAttributes: [
            { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
            { type: forge.pki.oids.messageDigest },
            { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
        ],
    });
    p7.sign();
    const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
    return forge.util.encode64(der);
}

async function loginCms(service: string, creds: ArcaCredentials): Promise<AccessTicket> {
    const cms = signTra(buildTra(service), creds.certPem, creds.keyPem);
    const body =
        `<wsaa:loginCms xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">` +
        `<wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms>`;
    const xml = await soapCall(creds.production ? WSAA_URL.production : WSAA_URL.testing, "", body);
    const ret = tagValue(xml, "loginCmsReturn");
    if (!ret) throw new Error("WSAA: respuesta sin loginCmsReturn");
    const ticket = unescapeXml(ret);
    const token = tagValue(ticket, "token");
    const sign = tagValue(ticket, "sign");
    const expiration = tagValue(ticket, "expirationTime");
    if (!token || !sign || !expiration) throw new Error("WSAA: ticket de acceso incompleto");
    return { token, sign, expiresAt: new Date(expiration) };
}

/**
 * TA vigente para el servicio: el guardado si le quedan más de 5 minutos, o uno
 * nuevo pedido a WSAA (y guardado). Un advisory lock evita que dos pedidos
 * simultáneos pidan dos TA a la vez (ARCA rechaza el segundo).
 */
export async function getAccessTicket(service: string, creds: ArcaCredentials): Promise<AccessTicket> {
    const key = { cuit: creds.cuit, service, production: creds.production };

    const cached = await readTicket(key);
    if (cached && cached.expiresAt.getTime() - Date.now() > 5 * 60 * 1000) return cached;

    return prisma.$transaction(
        async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"arca-wsaa:" + creds.cuit + ":" + service})::bigint)`;
            const again = await readTicket(key, tx);
            if (again && again.expiresAt.getTime() - Date.now() > 5 * 60 * 1000) return again;

            const fresh = await loginCms(service, creds);
            await tx.$executeRaw`
                INSERT INTO public.arca_access_tickets (cuit, service, production, token, sign, expires_at, updated_at)
                VALUES (${key.cuit}, ${service}, ${key.production}, ${fresh.token}, ${fresh.sign}, ${fresh.expiresAt}, now())
                ON CONFLICT (cuit, service, production)
                DO UPDATE SET token = EXCLUDED.token, sign = EXCLUDED.sign,
                              expires_at = EXCLUDED.expires_at, updated_at = now()`;
            return fresh;
        },
        { timeout: 30_000, maxWait: 10_000 }
    );
}

async function readTicket(
    key: { cuit: string; service: string; production: boolean },
    tx: Pick<typeof prisma, "$queryRaw"> = prisma
): Promise<AccessTicket | null> {
    const rows = await tx.$queryRaw<Array<{ token: string; sign: string; expires_at: Date }>>`
        SELECT token, sign, expires_at FROM public.arca_access_tickets
        WHERE cuit = ${key.cuit} AND service = ${key.service} AND production = ${key.production}`;
    const r = rows[0];
    return r ? { token: r.token, sign: r.sign, expiresAt: new Date(r.expires_at) } : null;
}

import fs from 'fs';
import path from 'path';
import { getAccessTicket, type ArcaCredentials } from '@/lib/arca/wsaa';
import { getLastVoucher, requestCae, type VoucherRequest } from '@/lib/arca/wsfe';

if (typeof window !== 'undefined') {
    throw new Error('El cliente de ARCA no debe cargarse en el navegador.');
}

/**
 * Cliente de factura electrónica, conectado DIRECTO a ARCA (WSAA + WSFEv1).
 * El certificado y la clave se usan solo en este servidor para firmar el
 * ingreso: no pasan por ningún servicio de terceros.
 *
 * Mantiene la forma `afip.ElectronicBilling.getLastVoucher / createVoucher`
 * que usaba el SDK anterior, para no tocar a quienes lo llaman.
 */
export const getAfipClient = (cuitEmisor?: string | null) => {
    const cuitRaw = (cuitEmisor ?? process.env.AFIP_CUIT)?.replace(/\D/g, "") ?? "";
    const cuit = cuitRaw.length === 11 ? cuitRaw : process.env.AFIP_CUIT?.replace(/\D/g, "") ?? "";
    const production = process.env.AFIP_PRODUCTION === "true";

    if (!cuit || cuit.length !== 11) {
        throw new Error("CUIT del emisor inválido o faltante. Configurá el CUIT en Ajustes > Datos fiscales o en .env como AFIP_CUIT (11 dígitos).");
    }

    const { certPem, keyPem } = loadCertificate();
    const creds: ArcaCredentials = { cuit, certPem, keyPem, production };
    console.log(`[ARCA] Modo: ${production ? "PRODUCCIÓN" : "HOMOLOGACIÓN"} | CUIT: ${cuit}`);

    const auth = async () => ({ ticket: await getAccessTicket("wsfe", creds), cuit, production });

    return {
        production,
        ElectronicBilling: {
            async getLastVoucher(ptoVta: number, cbteTipo: number): Promise<number> {
                return getLastVoucher(await auth(), ptoVta, cbteTipo);
            },
            /**
             * Pide el CAE. Acepta `CbteAsoc` (nombre del SDK anterior) o
             * `CbtesAsoc`; a los asociados les agrega el CUIT del emisor.
             */
            async createVoucher(data: Record<string, any>): Promise<{ CAE: string; CAE_FchVto: string; observaciones: string[] }> {
                const asoc = (data.CbtesAsoc ?? data.CbteAsoc) as VoucherRequest["CbtesAsoc"] | undefined;
                const voucher: VoucherRequest = {
                    PtoVta: data.PtoVta,
                    CbteTipo: data.CbteTipo,
                    Concepto: data.Concepto,
                    DocTipo: data.DocTipo,
                    DocNro: data.DocNro,
                    CbteDesde: data.CbteDesde,
                    CbteHasta: data.CbteHasta,
                    CbteFch: data.CbteFch,
                    ImpTotal: data.ImpTotal,
                    ImpTotConc: data.ImpTotConc ?? 0,
                    ImpNeto: data.ImpNeto,
                    ImpOpEx: data.ImpOpEx ?? 0,
                    ImpTrib: data.ImpTrib ?? 0,
                    ImpIVA: data.ImpIVA ?? 0,
                    FchServDesde: data.FchServDesde,
                    FchServHasta: data.FchServHasta,
                    FchVtoPago: data.FchVtoPago,
                    MonId: data.MonId ?? "PES",
                    MonCotiz: data.MonCotiz ?? 1,
                    CondicionIVAReceptorId: data.CondicionIVAReceptorId,
                    CbtesAsoc: asoc?.map((c) => ({ ...c, Cuit: c.Cuit ?? cuit })),
                };
                return requestCae(await auth(), voucher);
            },
        },
    };
};

/** Certificado y clave: variables de entorno en base64 (Vercel) o archivos en ./certs. */
function loadCertificate(): { certPem: string; keyPem: string } {
    let certPem = process.env.AFIP_CERT_B64
        ? Buffer.from(process.env.AFIP_CERT_B64, "base64").toString("utf-8")
        : null;
    let keyPem = process.env.AFIP_KEY_B64
        ? Buffer.from(process.env.AFIP_KEY_B64, "base64").toString("utf-8")
        : null;

    if (!certPem || !keyPem) {
        try {
            const rootDir = process.cwd();
            const findFile = (ext: string): string | null => {
                for (const dir of [path.join(rootDir, 'certs'), rootDir]) {
                    if (fs.existsSync(dir)) {
                        const files = fs.readdirSync(dir).filter(f => f.endsWith(ext));
                        if (files.length > 0) return path.join(dir, files[0]);
                    }
                }
                return null;
            };
            const certPath = findFile('.crt');
            const keyPath = findFile('.key');
            if (certPath && keyPath) {
                console.log(`[ARCA] Usando certificados locales: ${path.basename(certPath)} | ${path.basename(keyPath)}`);
                certPem = fs.readFileSync(certPath, 'utf8');
                keyPem = fs.readFileSync(keyPath, 'utf8');
            }
        } catch (err) {
            console.error("[ARCA] Error buscando certificados locales:", err);
        }
    }

    if (!certPem || !keyPem) {
        throw new Error("Faltan certificados de ARCA. Configurá AFIP_KEY_B64/AFIP_CERT_B64 o colocá los archivos .crt y .key en /certs.");
    }
    return { certPem, keyPem };
}

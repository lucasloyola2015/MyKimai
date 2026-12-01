/**
 * Prueba de conexión directa con ARCA, de solo lectura: entra por WSAA con el
 * certificado y consulta el último comprobante autorizado (no emite nada).
 *
 *   npx tsx scripts/arca-ultimo-comprobante.ts [ptoVta=3] [cbteTipo=11]
 *
 * Usa AFIP_CUIT / AFIP_PRODUCTION / AFIP_*_B64 (o ./certs) y DATABASE_URL de
 * .env.local (el ticket de WSAA se guarda en la base).
 */
import fs from "fs";

for (const l of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

async function main() {
    const { getAfipClient } = await import("../lib/afip");
    const ptoVta = Number(process.argv[2] ?? 3);
    const cbteTipo = Number(process.argv[3] ?? 11);
    const afip = getAfipClient();
    const ultimo = await afip.ElectronicBilling.getLastVoucher(ptoVta, cbteTipo);
    console.log(`Último comprobante autorizado — PtoVta ${ptoVta}, tipo ${cbteTipo}: ${ultimo}`);
    process.exit(0);
}

main().catch((e) => {
    console.error("ERROR:", e.message);
    process.exit(1);
});

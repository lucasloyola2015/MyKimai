-- Ticket de acceso (TA) de WSAA para la conexión directa con ARCA.
-- ARCA no entrega un TA nuevo mientras haya uno vigente (≈12 h) para el mismo
-- certificado y servicio, así que se guarda y se reutiliza hasta que vence.
CREATE TABLE IF NOT EXISTS public.arca_access_tickets (
    cuit        varchar(11)  NOT NULL,
    service     varchar(50)  NOT NULL,
    production  boolean      NOT NULL,
    token       text         NOT NULL,
    sign        text         NOT NULL,
    expires_at  timestamptz  NOT NULL,
    updated_at  timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (cuit, service, production)
);

-- Solo el servidor (conexión directa) la usa: RLS activo y sin políticas, así
-- no es accesible desde la API pública de Supabase.
ALTER TABLE public.arca_access_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.arca_access_tickets FROM anon, authenticated;

-- =============================================================================
-- 0033 · autorizacao legal do sorteio
--
-- Rifa paga so e licita para entidade beneficente com autorizacao previa
-- (Lei 5.768/1971). O organizador registra; a PLATAFORMA confere. A exigencia
-- em si mora na API (REQUIRE_DRAW_AUTHORIZATION); aqui ficam o registro, o
-- isolamento por comunidade e a garantia de que o organizador nunca marca a
-- propria autorizacao como verificada.
-- =============================================================================

CREATE TABLE public.draw_authorizations (
  draw_id              uuid PRIMARY KEY,
  tenant_id            uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  holder_name          text NOT NULL,
  holder_cnpj          text NOT NULL,
  authority            text NOT NULL,
  authorization_number text NOT NULL,
  valid_from           date NOT NULL,
  valid_until          date NOT NULL,
  document_url         text NOT NULL,
  status               text NOT NULL DEFAULT 'PENDENTE',
  decision_note        text,
  submitted_by         uuid REFERENCES public.users (id) ON DELETE SET NULL,
  decided_by           uuid REFERENCES public.users (id) ON DELETE SET NULL,
  decided_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT draw_authorizations_draw_fk FOREIGN KEY (tenant_id, draw_id)
    REFERENCES public.draws (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT draw_authorizations_status_known CHECK (status IN ('PENDENTE', 'VERIFICADA', 'RECUSADA')),
  CONSTRAINT draw_authorizations_cnpj_format CHECK (holder_cnpj ~ '^\d{14}$'),
  CONSTRAINT draw_authorizations_validity CHECK (valid_until >= valid_from),
  CONSTRAINT draw_authorizations_https CHECK (document_url ~* '^https://' AND char_length(document_url) <= 2000),
  CONSTRAINT draw_authorizations_lengths CHECK (
    char_length(holder_name) BETWEEN 3 AND 200
    AND char_length(authority) BETWEEN 2 AND 120
    AND char_length(authorization_number) BETWEEN 3 AND 80
    AND (decision_note IS NULL OR char_length(decision_note) <= 500)
  )
);

CREATE TRIGGER draw_authorizations_touch_updated_at
  BEFORE UPDATE ON public.draw_authorizations
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- Quem nao e a plataforma so grava PENDENTE: enviar ou trocar o documento zera a
-- conferencia anterior.
CREATE FUNCTION app.draw_authorizations_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF session_user IN ('app_user', 'app_worker') AND NOT app.has_platform_access() THEN
    NEW.status := 'PENDENTE';
    NEW.decision_note := NULL;
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION app.draw_authorizations_guard() FROM PUBLIC;

CREATE TRIGGER draw_authorizations_guard
  BEFORE INSERT OR UPDATE ON public.draw_authorizations
  FOR EACH ROW EXECUTE FUNCTION app.draw_authorizations_guard();

ALTER TABLE public.draw_authorizations ENABLE ROW LEVEL SECURITY;
CREATE POLICY draw_authorizations_select ON public.draw_authorizations FOR SELECT
  USING (tenant_id = app.current_tenant_id() OR app.has_platform_access());
CREATE POLICY draw_authorizations_insert ON public.draw_authorizations FOR INSERT
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY draw_authorizations_update ON public.draw_authorizations FOR UPDATE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON public.draw_authorizations TO app_user;
GRANT UPDATE (holder_name, holder_cnpj, authority, authorization_number, valid_from, valid_until,
              document_url, status, decision_note, submitted_by, decided_by, decided_at)
  ON public.draw_authorizations TO app_user;
GRANT SELECT ON public.draw_authorizations TO app_worker;

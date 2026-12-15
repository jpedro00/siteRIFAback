-- Migrations 0033 e 0034 (Clube da Rifa). Cole inteiro no SQL Editor do Supabase e execute UMA vez.
-- Cada migration roda na propria transacao e e registrada em schema_migrations (mesmo checksum do db:migrate).

CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, name text NOT NULL, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());

-- ===== 0033_draw_authorizations =====
BEGIN;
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

INSERT INTO schema_migrations (version, name, checksum) VALUES ('0033', 'draw_authorizations', '27313428537ac645212c14ddee4e01e8796375a61ce61d437c3ef23698fb569d');
COMMIT;

-- ===== 0034_buyer_emails =====
BEGIN;
-- 0034 · Fila de e-mails ao comprador
--
-- Aviso de pagamento confirmado e de resultado, SO para quem consentiu
-- (`orders.messaging_consent_at`) e informou e-mail. O texto e montado quando o
-- evento e consumido; o envio e do job `enviar-emails`. `dedupe_key` garante um
-- e-mail por pedido e tipo. Nao ha acesso para `app_user`: so o worker le e grava.

CREATE TABLE public.buyer_emails (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  order_id        uuid NOT NULL,
  kind            text NOT NULL,
  to_email        text NOT NULL,
  to_name         text NOT NULL,
  subject         text NOT NULL,
  body            text NOT NULL,
  dedupe_key      text NOT NULL,
  status          text NOT NULL DEFAULT 'PENDENTE',
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT buyer_emails_order_fk FOREIGN KEY (tenant_id, order_id)
    REFERENCES public.orders (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_emails_dedupe UNIQUE (dedupe_key),
  CONSTRAINT buyer_emails_kind_known CHECK (kind IN ('ORDER_PAID', 'RESULT_PUBLISHED')),
  CONSTRAINT buyer_emails_status_known CHECK (status IN ('PENDENTE', 'ENVIADO', 'FALHOU')),
  CONSTRAINT buyer_emails_sent_consistent CHECK ((status = 'ENVIADO') = (sent_at IS NOT NULL))
);

CREATE INDEX buyer_emails_due_idx ON public.buyer_emails (next_attempt_at) WHERE status = 'PENDENTE';

ALTER TABLE public.buyer_emails ENABLE ROW LEVEL SECURITY;
CREATE POLICY buyer_emails_worker ON public.buyer_emails FOR ALL TO app_worker
  USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON public.buyer_emails TO app_worker;

-- O worker nao le `buyers` nem `orders` direto. Esta funcao devolve SO quem consentiu em
-- receber mensagens e informou e-mail, de pedidos PAGOS, com os numeros do pedido.
CREATE FUNCTION app.worker_email_recipients(p_draw_id uuid, p_order_id uuid DEFAULT NULL)
RETURNS TABLE (order_id uuid, buyer_name text, email text, total_cents integer, numbers integer[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT o.id, b.name, b.email, o.total_cents,
         COALESCE((SELECT array_agg(i.number ORDER BY i.number) FROM public.order_items i WHERE i.order_id = o.id),
                  ARRAY[]::integer[])
    FROM public.orders o
    JOIN public.buyers b ON b.tenant_id = o.tenant_id AND b.id = o.buyer_id
   WHERE o.draw_id = p_draw_id
     AND (p_order_id IS NULL OR o.id = p_order_id)
     AND o.status = 'PAGO'
     AND o.messaging_consent_at IS NOT NULL
     AND b.email IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION app.worker_email_recipients(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.worker_email_recipients(uuid, uuid) TO app_worker;

-- Titulo e nome da comunidade para o texto do e-mail.
CREATE FUNCTION app.worker_email_draw_info(p_draw_id uuid)
RETURNS TABLE (title text, total_numbers integer, community text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT d.title, d.total_numbers, t.name FROM public.draws d JOIN public.tenants t ON t.id = d.tenant_id
   WHERE d.id = p_draw_id;
$$;
REVOKE EXECUTE ON FUNCTION app.worker_email_draw_info(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.worker_email_draw_info(uuid) TO app_worker;

INSERT INTO schema_migrations (version, name, checksum) VALUES ('0034', 'buyer_emails', '0d0bc5a5f8cbcf32fe52f26e73cdb1ef0bedb3d78c6cba7132f892355d2c97b8');
COMMIT;

-- Conferencia: deve listar 0033 e 0034.
SELECT version, name, applied_at FROM schema_migrations WHERE version IN ('0033','0034');

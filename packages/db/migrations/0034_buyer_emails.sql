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

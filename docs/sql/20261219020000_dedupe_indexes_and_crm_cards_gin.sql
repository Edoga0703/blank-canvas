-- DB-202 & DB-203: Elimina índices duplicados/redundantes en mensagens y crm_cards,
-- y crea índices GIN trigram/tags en crm_cards para acelerar búsqueda del Kanban.
-- En VPS live aplicar con DROP/CREATE INDEX CONCURRENTLY fuera de transacción.

DROP INDEX IF EXISTS public.mensagens_company_numero_created_idx;
DROP INDEX IF EXISTS public.mensagens_thread_idx;
DROP INDEX IF EXISTS public.idx_mensagens_company;
DROP INDEX IF EXISTS public.idx_crm_cards_company;

CREATE INDEX IF NOT EXISTS idx_crm_cards_nome_trgm
  ON public.crm_cards USING gin (nome public.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_crm_cards_numero_trgm
  ON public.crm_cards USING gin (numero public.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_crm_cards_tags_gin
  ON public.crm_cards USING gin (tags);

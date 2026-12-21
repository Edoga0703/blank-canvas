-- Tanda V10: Normalizar agent_config.idioma ('pt-BR' -> 'pt', 'es-ES' -> 'es', 'en-US' -> 'en')
-- y alinear el DEFAULT con los códigos soportados por la app ('es' | 'en' | 'pt').

UPDATE public.agent_config
SET idioma = CASE
  WHEN lower(replace(btrim(idioma), '_', '-')) LIKE 'pt%' THEN 'pt'
  WHEN lower(replace(btrim(idioma), '_', '-')) LIKE 'en%' THEN 'en'
  WHEN lower(replace(btrim(idioma), '_', '-')) LIKE 'es%' THEN 'es'
  ELSE 'es'
END
WHERE idioma IS NOT NULL
  AND idioma NOT IN ('es', 'en', 'pt');

ALTER TABLE public.agent_config
  ALTER COLUMN idioma SET DEFAULT 'es';

-- Código REV como no site de prospecção (manual 2.8): maior número existente + 1, também
-- para os cartões criados na plataforma. A sequência que começava em 10000 sai; quem já
-- recebeu REV-10000 ou mais é renumerado para logo depois do maior REV de cada organização.
-- Se o espelho trouxer do site um REV que já foi dado aqui, o cartão daqui é renumerado
-- (o do site manda enquanto o espelho estiver ligado).
WITH numeros AS (
  SELECT s."credenciamento_id", c."organizacao_id",
         substring(s."codigo_rev" from '^[Rr][Ee][Vv]-?([0-9]{1,9})$')::BIGINT AS n
  FROM "credenciamentos_starlink" s
  JOIN "credenciamentos" c ON c."id" = s."credenciamento_id"
),
base AS (
  SELECT "organizacao_id", COALESCE(MAX(n), 0) AS m FROM numeros WHERE n < 10000 GROUP BY "organizacao_id"
),
alvo AS (
  SELECT "credenciamento_id", "organizacao_id",
         row_number() OVER (PARTITION BY "organizacao_id" ORDER BY n) AS rn
  FROM numeros WHERE n >= 10000
)
UPDATE "credenciamentos_starlink" s
SET "codigo_rev" = 'REV-' || (COALESCE(b.m, 0) + a.rn)::TEXT
FROM alvo a
LEFT JOIN base b ON b."organizacao_id" = a."organizacao_id"
WHERE s."credenciamento_id" = a."credenciamento_id";

DROP SEQUENCE IF EXISTS "starlink_codigo_rev_seq";

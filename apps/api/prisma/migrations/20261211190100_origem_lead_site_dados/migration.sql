-- Preenche as origens novas (migração anterior) nos cartões que já existem.

-- 1. Cartões que vieram do site dela: a origem segue o texto dela (origem_contato).
--    A regravação diária do espelho faria o mesmo; aqui fica certo já no deploy.
UPDATE "credenciamentos_starlink" SET "origem_lead" = 'ROTA_VISITA'
WHERE "origem_contato" ILIKE 'rota%';

UPDATE "credenciamentos_starlink" SET "origem_lead" = 'PROSPECCAO_SISTEMA'
WHERE "origem_contato" ILIKE 'prospec%'
  AND ("origem_contato" ILIKE '%autom%' OR "origem_contato" ILIKE '%sistema%');

UPDATE "credenciamentos_starlink" SET "origem_lead" = 'PROSPECCAO_CONSULTOR'
WHERE "origem_contato" ILIKE 'prospec%'
  AND NOT ("origem_contato" ILIKE '%autom%' OR "origem_contato" ILIKE '%sistema%')
  AND ("origem_contato" ILIKE '%consultor%' OR "origem_contato" ILIKE '%comercial%');

-- 2. Cartões da plataforma ainda em "Prospecção ativa" (sem texto do site).
--    Salvos pela Prospecção do Campo (busca ou fila de pendentes) → automática sistema, como no site.
UPDATE "credenciamentos_starlink" s SET "origem_lead" = 'PROSPECCAO_SISTEMA'
FROM "credenciamentos" c
WHERE c."id" = s."credenciamento_id"
  AND s."origem_lead" = 'PROSPECCAO_ATIVA'
  AND s."origem_contato" IS NULL
  AND (
    EXISTS (SELECT 1 FROM "prospeccao_pendentes" p WHERE p."vinculo_id" = c."id")
    OR c."observacoes" ILIKE 'Encontrado pela Prospecção%'
    OR c."observacoes" ILIKE 'Achado %'
  );

--    O resto foi escolhido à mão no cadastro → prospecção comercial (consultor).
UPDATE "credenciamentos_starlink" SET "origem_lead" = 'PROSPECCAO_CONSULTOR'
WHERE "origem_lead" = 'PROSPECCAO_ATIVA' AND "origem_contato" IS NULL;

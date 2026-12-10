-- Fase 3 (spec 2026-12-09): origem bruta do site e conferência do Dashboard.
ALTER TABLE "credenciamentos_starlink" ADD COLUMN "origem_contato" TEXT;
ALTER TABLE "espelho_execucoes" ADD COLUMN "conferencia" JSONB;

-- A rodada do espelho é incremental (pula a empresa cujo atualizado_em não mudou).
-- O prefixo REGRAVAR: faz a próxima rodada regravar só o cartão (preenche origem_contato)
-- sem buscar de novo os contatos, que dessa versão já foram copiados. Sem marca (NULL) fica como está.
UPDATE "espelho_vinculos" SET "atualizado_em_dela" = 'REGRAVAR:' || "atualizado_em_dela" WHERE "atualizado_em_dela" IS NOT NULL;

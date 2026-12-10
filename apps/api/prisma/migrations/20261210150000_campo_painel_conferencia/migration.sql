-- Fase 3 (spec 2026-12-09): origem bruta do site e conferência do Dashboard.
ALTER TABLE "credenciamentos_starlink" ADD COLUMN "origem_contato" TEXT;
ALTER TABLE "espelho_execucoes" ADD COLUMN "conferencia" JSONB;

-- A rodada do espelho é incremental (pula a empresa cujo atualizado_em não mudou):
-- zerar a marca faz a próxima rodada regravar todos os cartões e preencher origem_contato.
UPDATE "espelho_vinculos" SET "atualizado_em_dela" = NULL;

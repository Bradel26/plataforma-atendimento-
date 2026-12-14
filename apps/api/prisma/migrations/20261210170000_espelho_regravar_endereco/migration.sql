-- O espelho passou a gravar a cidade/UF da ficha do site no contato e na conta
-- (a UF do contato vinha do DDD do telefone). Marca os vínculos para a próxima rodada
-- regravar o cartão sem buscar de novo os contatos (prefixo REGRAVAR:, ver espelho.service.ts).
UPDATE "espelho_vinculos" SET "atualizado_em_dela" = 'REGRAVAR:' || "atualizado_em_dela"
WHERE "atualizado_em_dela" IS NOT NULL AND "atualizado_em_dela" NOT LIKE 'REGRAVAR:%';

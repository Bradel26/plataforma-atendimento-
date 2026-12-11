-- Prospecção: a busca também pode ser por microrregião (como no site de prospecção).
-- Vazio nas pesquisas antigas, que continuam com a mesma chave.
ALTER TABLE "prospeccao_pesquisas" ADD COLUMN "microrregiao" TEXT NOT NULL DEFAULT '';

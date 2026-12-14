-- Histórico das buscas da Prospecção do Campo Starlink.
CREATE TABLE "prospeccao_pesquisas" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "chave" TEXT NOT NULL,
    "termo" TEXT NOT NULL,
    "uf" TEXT NOT NULL,
    "cidade" TEXT NOT NULL,
    "escopo" TEXT NOT NULL,
    "consulta" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "novos" INTEGER NOT NULL,
    "excluidos" INTEGER NOT NULL,
    "resultados" JSONB NOT NULL,
    "usuario_id" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prospeccao_pesquisas_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prospeccao_pesquisas_organizacao_id_chave_key" ON "prospeccao_pesquisas"("organizacao_id", "chave");
CREATE INDEX "prospeccao_pesquisas_organizacao_id_atualizado_em_idx" ON "prospeccao_pesquisas"("organizacao_id", "atualizado_em");

ALTER TABLE "prospeccao_pesquisas" ADD CONSTRAINT "prospeccao_pesquisas_organizacao_id_fkey"
FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "prospeccao_pesquisas"
  ADD CONSTRAINT "prospeccao_pesquisas_organizacao_id_nao_vazio"
  CHECK ("organizacao_id" <> '');

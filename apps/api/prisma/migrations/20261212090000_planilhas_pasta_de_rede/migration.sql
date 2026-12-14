-- Sincronização com as planilhas da pasta de rede (manual 13): envios recebidos do
-- agente e os campos de cada cartão que passam a vir das planilhas. Só aditiva.

-- CreateTable
CREATE TABLE "planilha_sincronizacoes" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "iniciada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminada_em" TIMESTAMP(3),
    "simulacao" BOOLEAN NOT NULL,
    "arquivo" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "impressao" TEXT NOT NULL,
    "linhas" INTEGER NOT NULL DEFAULT 0,
    "criados" INTEGER NOT NULL DEFAULT 0,
    "atualizados" INTEGER NOT NULL DEFAULT 0,
    "sem_mudanca" INTEGER NOT NULL DEFAULT 0,
    "nao_encontrados" INTEGER NOT NULL DEFAULT 0,
    "pendencias" JSONB NOT NULL DEFAULT '[]',
    "campos" JSONB NOT NULL DEFAULT '{}',
    "exemplos" JSONB NOT NULL DEFAULT '[]',
    "erro" TEXT,

    CONSTRAINT "planilha_sincronizacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "planilha_donos" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "credenciamento_id" TEXT NOT NULL,
    "campos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "planilha_donos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "planilha_sincronizacoes_organizacao_id_arquivo_iniciada_em_idx" ON "planilha_sincronizacoes"("organizacao_id", "arquivo", "iniciada_em");

-- CreateIndex
CREATE INDEX "planilha_donos_credenciamento_id_idx" ON "planilha_donos"("credenciamento_id");

-- CreateIndex
CREATE UNIQUE INDEX "planilha_donos_organizacao_id_credenciamento_id_key" ON "planilha_donos"("organizacao_id", "credenciamento_id");

-- AddForeignKey
ALTER TABLE "planilha_sincronizacoes" ADD CONSTRAINT "planilha_sincronizacoes_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilha_donos" ADD CONSTRAINT "planilha_donos_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilha_donos" ADD CONSTRAINT "planilha_donos_credenciamento_id_fkey" FOREIGN KEY ("credenciamento_id") REFERENCES "credenciamentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "planilha_sincronizacoes"
  ADD CONSTRAINT "planilha_sincronizacoes_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> '');

ALTER TABLE "planilha_donos"
  ADD CONSTRAINT "planilha_donos_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> '');

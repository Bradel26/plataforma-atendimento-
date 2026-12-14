-- Espelho do site de prospecção (spec 2026-12-09): campos da ficha dela no cartão
-- Starlink, contatos espelhados, ligação empresa dela <-> cartão e execuções.
-- Só aditiva (proxima_acao do contato passa a aceitar nulo).

-- AlterTable
ALTER TABLE "credenciamentos_starlink" ADD COLUMN     "ativacoes_acum" INTEGER,
ADD COLUMN     "ativacoes_mes" INTEGER,
ADD COLUMN     "canal" TEXT,
ADD COLUMN     "capacidade_vendas_mes" INTEGER,
ADD COLUMN     "codigo_rev" TEXT,
ADD COLUMN     "data_apresentacao" DATE,
ADD COLUMN     "data_cadastro" DATE,
ADD COLUMN     "data_cred" DATE,
ADD COLUMN     "data_inicio_cred" DATE,
ADD COLUMN     "data_interesse" DATE,
ADD COLUMN     "data_lead" DATE,
ADD COLUMN     "data_primeira_venda" DATE,
ADD COLUMN     "data_ultima_venda" DATE,
ADD COLUMN     "equipe_tecnica" BOOLEAN,
ADD COLUMN     "exp_antenas" BOOLEAN,
ADD COLUMN     "id_vsm" TEXT,
ADD COLUMN     "inscricao_estadual" TEXT,
ADD COLUMN     "interesse_parceiro" TEXT,
ADD COLUMN     "ja_starlink" BOOLEAN,
ADD COLUMN     "loja_fisica" BOOLEAN,
ADD COLUMN     "microrregiao" TEXT,
ADD COLUMN     "pendencia_vsm" TEXT,
ADD COLUMN     "possui_estoque" BOOLEAN,
ADD COLUMN     "prioridade" TEXT,
ADD COLUMN     "produtos" TEXT,
ADD COLUMN     "qtd_filiais" INTEGER,
ADD COLUMN     "resp_cargo" TEXT,
ADD COLUMN     "resp_email" TEXT,
ADD COLUMN     "resp_nome" TEXT,
ADD COLUMN     "resp_telefone" TEXT,
ADD COLUMN     "resp_whatsapp" TEXT,
ADD COLUMN     "responsavel_texto" TEXT,
ADD COLUMN     "site_instagram" TEXT,
ADD COLUMN     "status_comercial" TEXT,
ADD COLUMN     "status_vsm" TEXT;

-- AlterTable
ALTER TABLE "credenciamento_contatos" ADD COLUMN     "id_site_antigo" INTEGER,
ALTER COLUMN "proxima_acao" DROP NOT NULL,
ALTER COLUMN "proxima_acao_em" DROP NOT NULL;

-- CreateTable
CREATE TABLE "espelho_vinculos" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "id_site_antigo" INTEGER NOT NULL,
    "credenciamento_id" TEXT NOT NULL,
    "atualizado_em_dela" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "espelho_vinculos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "espelho_execucoes" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "iniciada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminada_em" TIMESTAMP(3),
    "simulacao" BOOLEAN NOT NULL,
    "empresas_dela" INTEGER NOT NULL DEFAULT 0,
    "criados" INTEGER NOT NULL DEFAULT 0,
    "atualizados" INTEGER NOT NULL DEFAULT 0,
    "arquivados" INTEGER NOT NULL DEFAULT 0,
    "contatos_novos" INTEGER NOT NULL DEFAULT 0,
    "pendentes_novos" INTEGER NOT NULL DEFAULT 0,
    "pendentes_removidos" INTEGER NOT NULL DEFAULT 0,
    "ambiguos" JSONB NOT NULL DEFAULT '[]',
    "sem_responsavel" JSONB NOT NULL DEFAULT '[]',
    "erro" TEXT,

    CONSTRAINT "espelho_execucoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "espelho_vinculos_credenciamento_id_idx" ON "espelho_vinculos"("credenciamento_id");

-- CreateIndex
CREATE UNIQUE INDEX "espelho_vinculos_organizacao_id_id_site_antigo_key" ON "espelho_vinculos"("organizacao_id", "id_site_antigo");

-- CreateIndex
CREATE INDEX "espelho_execucoes_organizacao_id_iniciada_em_idx" ON "espelho_execucoes"("organizacao_id", "iniciada_em");

-- CreateIndex
CREATE UNIQUE INDEX "credenciamento_contatos_credenciamento_id_id_site_antigo_key" ON "credenciamento_contatos"("credenciamento_id", "id_site_antigo");

-- AddForeignKey
ALTER TABLE "espelho_vinculos" ADD CONSTRAINT "espelho_vinculos_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "espelho_vinculos" ADD CONSTRAINT "espelho_vinculos_credenciamento_id_fkey" FOREIGN KEY ("credenciamento_id") REFERENCES "credenciamentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "espelho_execucoes" ADD CONSTRAINT "espelho_execucoes_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "espelho_vinculos"
  ADD CONSTRAINT "espelho_vinculos_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> '');

ALTER TABLE "espelho_execucoes"
  ADD CONSTRAINT "espelho_execucoes_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> '');

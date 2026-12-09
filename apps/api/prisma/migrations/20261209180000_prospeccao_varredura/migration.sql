-- Varredura automática da Prospecção: fila de pendentes, onde a varredura parou
-- e as empresas da base pública de CNPJs da Receita Federal.
CREATE TABLE "prospeccao_pendentes" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "chave" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT '',
    "endereco" TEXT NOT NULL DEFAULT '',
    "cidade" TEXT NOT NULL DEFAULT '',
    "uf" TEXT NOT NULL DEFAULT '',
    "telefone" TEXT NOT NULL DEFAULT '',
    "whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "site" TEXT NOT NULL DEFAULT '',
    "fonte" TEXT NOT NULL DEFAULT '',
    "rede" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "perfil" TEXT NOT NULL DEFAULT '',
    "cnpj" TEXT,
    "razao_social" TEXT,
    "email" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'VARREDURA',
    "termo" TEXT NOT NULL DEFAULT '',
    "encontrado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "descartado_em" TIMESTAMP(3),
    "descartado_por" TEXT,
    "aprovado_em" TIMESTAMP(3),
    "vinculo_id" TEXT,

    CONSTRAINT "prospeccao_pendentes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prospeccao_pendentes_organizacao_id_chave_key" ON "prospeccao_pendentes"("organizacao_id", "chave");
CREATE INDEX "prospeccao_pendentes_organizacao_id_encontrado_em_idx" ON "prospeccao_pendentes"("organizacao_id", "encontrado_em");

ALTER TABLE "prospeccao_pendentes" ADD CONSTRAINT "prospeccao_pendentes_organizacao_id_fkey"
FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "prospeccao_pendentes"
  ADD CONSTRAINT "prospeccao_pendentes_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> ''),
  ADD CONSTRAINT "prospeccao_pendentes_origem_valida" CHECK ("origem" IN ('VARREDURA', 'RECEITA', 'SITE_ANTIGO'));

CREATE TABLE "prospeccao_varreduras" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "termo_idx" INTEGER NOT NULL DEFAULT 0,
    "ultima_em" TIMESTAMP(3),
    "ultimo_resumo" JSONB,

    CONSTRAINT "prospeccao_varreduras_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prospeccao_varreduras_organizacao_id_key" ON "prospeccao_varreduras"("organizacao_id");

ALTER TABLE "prospeccao_varreduras" ADD CONSTRAINT "prospeccao_varreduras_organizacao_id_fkey"
FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "prospeccao_varreduras"
  ADD CONSTRAINT "prospeccao_varreduras_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> '');

CREATE TABLE "prospeccao_empresas_receita" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "cnpj" TEXT NOT NULL,
    "razao_social" TEXT NOT NULL,
    "nome_fantasia" TEXT NOT NULL,
    "cnae_principal" TEXT NOT NULL,
    "grupo" TEXT NOT NULL,
    "prioridade" INTEGER NOT NULL,
    "uf" TEXT NOT NULL,
    "municipio" TEXT NOT NULL,
    "cidade_chave" TEXT NOT NULL,
    "endereco" TEXT NOT NULL,
    "cep" TEXT NOT NULL,
    "telefone" TEXT NOT NULL,
    "telefone2" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "inicio_atividade" TEXT NOT NULL,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prospeccao_empresas_receita_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prospeccao_empresas_receita_organizacao_id_cnpj_key" ON "prospeccao_empresas_receita"("organizacao_id", "cnpj");
CREATE INDEX "prospeccao_empresas_receita_organizacao_id_cidade_chave_idx" ON "prospeccao_empresas_receita"("organizacao_id", "cidade_chave");

ALTER TABLE "prospeccao_empresas_receita" ADD CONSTRAINT "prospeccao_empresas_receita_organizacao_id_fkey"
FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "prospeccao_empresas_receita"
  ADD CONSTRAINT "prospeccao_empresas_receita_organizacao_id_nao_vazio" CHECK ("organizacao_id" <> '');

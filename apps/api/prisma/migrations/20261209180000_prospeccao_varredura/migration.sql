-- Varredura automática da Prospecção: fila de pendentes e onde a varredura parou.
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
  ADD CONSTRAINT "prospeccao_pendentes_origem_valida" CHECK ("origem" IN ('VARREDURA', 'SITE_ANTIGO'));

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

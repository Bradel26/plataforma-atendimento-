-- Conciliação do Campo Starlink: decisões da gestão sobre pares de cartões parecidos.
CREATE TABLE "conciliacao_decisoes" (
    "id" TEXT NOT NULL,
    "organizacao_id" TEXT NOT NULL DEFAULT '',
    "vinculo_a" TEXT NOT NULL,
    "vinculo_b" TEXT NOT NULL,
    "decisao" TEXT NOT NULL,
    "principal_id" TEXT,
    "usuario_id" TEXT,
    "observacao" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conciliacao_decisoes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "conciliacao_decisoes_organizacao_id_vinculo_a_vinculo_b_key" ON "conciliacao_decisoes"("organizacao_id", "vinculo_a", "vinculo_b");

ALTER TABLE "conciliacao_decisoes" ADD CONSTRAINT "conciliacao_decisoes_organizacao_id_fkey"
FOREIGN KEY ("organizacao_id") REFERENCES "organizacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "conciliacao_decisoes"
  ADD CONSTRAINT "conciliacao_decisoes_organizacao_id_nao_vazio"
  CHECK ("organizacao_id" <> '');

ALTER TABLE "conciliacao_decisoes"
  ADD CONSTRAINT "conciliacao_decisoes_decisao_valida"
  CHECK ("decisao" IN ('RECUSADO', 'FUNDIDO'));

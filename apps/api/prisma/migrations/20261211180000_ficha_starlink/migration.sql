ALTER TABLE "contas"
  ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS "contas_filiais" (
  "id" TEXT NOT NULL,
  "conta_id" TEXT NOT NULL,
  "nome" TEXT,
  "cidade" TEXT,
  "uf" VARCHAR(2),
  "telefone" TEXT,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contas_filiais_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contas_filiais_conta_id_fkey" FOREIGN KEY ("conta_id") REFERENCES "contas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "contas_filiais_conta_id_criado_em_idx" ON "contas_filiais"("conta_id", "criado_em");

ALTER TABLE "credenciamento_contatos" ADD COLUMN IF NOT EXISTS "responsavel_id" TEXT;
DO $$ BEGIN
  ALTER TABLE "credenciamento_contatos" ADD CONSTRAINT "credenciamento_contatos_responsavel_id_fkey"
    FOREIGN KEY ("responsavel_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Código REV dos cartões criados na plataforma. O site de prospecção continua
-- numerando os dele (maior + 1, hoje perto de REV-1100) e o espelho copia esses
-- códigos; se a plataforma também seguisse "maior + 1", a próxima ficha de lá e a
-- próxima daqui teriam o mesmo número. Por isso a sequência daqui começa em 10000.
CREATE SEQUENCE IF NOT EXISTS "starlink_codigo_rev_seq" AS BIGINT MINVALUE 1 START WITH 10000;
SELECT setval(
  'starlink_codigo_rev_seq',
  GREATEST(
    10000,
    (SELECT COALESCE(MAX(NULLIF(regexp_replace("codigo_rev", '[^0-9]', '', 'g'), '')::BIGINT), 0) + 1 FROM "credenciamentos_starlink"),
    (SELECT last_value FROM "starlink_codigo_rev_seq")
  ),
  false
);

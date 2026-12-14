-- Follow-up das esteiras (TIM e Starlink): proxima acao, data de retorno, ultimo contato
-- e historico de contatos. So aditiva: colunas anulaveis e uma tabela nova.

ALTER TABLE "credenciamentos"
  ADD COLUMN "proxima_acao" TEXT,
  ADD COLUMN "proxima_acao_em" DATE,
  ADD COLUMN "ultimo_contato_em" DATE;

CREATE INDEX "credenciamentos_organizacao_id_operacao_proxima_acao_em_idx"
  ON "credenciamentos"("organizacao_id", "operacao", "proxima_acao_em");

CREATE TABLE "credenciamento_contatos" (
    "id" TEXT NOT NULL,
    "credenciamento_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "resumo" TEXT NOT NULL,
    "proxima_acao" TEXT NOT NULL,
    "proxima_acao_em" DATE NOT NULL,
    "autor_id" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credenciamento_contatos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "credenciamento_contatos_credenciamento_id_data_idx" ON "credenciamento_contatos"("credenciamento_id", "data");

ALTER TABLE "credenciamento_contatos" ADD CONSTRAINT "credenciamento_contatos_credenciamento_id_fkey"
  FOREIGN KEY ("credenciamento_id") REFERENCES "credenciamentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Starlink: vendas do parceiro, como no site de prospeccao (etiquetas do follow-up).
-- So aditiva: tres colunas anulaveis, fora do trilho (nao mudam a etapa).

-- AlterTable
ALTER TABLE "credenciamentos_starlink" ADD COLUMN "ja_vendeu" BOOLEAN,
ADD COLUMN "vendas_vsm" INTEGER,
ADD COLUMN "instalacoes_vsm" INTEGER;

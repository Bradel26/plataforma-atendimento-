-- Starlink: segmento, situacao do cadastro e "trabalha com telecom", como no site de prospeccao
-- (filtros do Mapa do Campo Starlink). So aditiva: dois enums novos e colunas anulaveis, fora do trilho.

-- CreateEnum
CREATE TYPE "SegmentoStarlink" AS ENUM ('TELECOM_ISP', 'INFORMATICA_ELETRONICOS', 'MATERIAL_CONSTRUCAO', 'AGROPECUARIA', 'ENERGIA_SOLAR', 'SEGURANCA_ELETRONICA', 'ASSISTENCIA_TECNICA', 'SUPERMERCADO_VAREJO', 'MOVEIS_ELETRO', 'OUTRO');

-- CreateEnum
CREATE TYPE "SituacaoCadastroStarlink" AS ENUM ('CHAVE_PIX', 'INAPTO_CNAE', 'CADASTRO_VSM', 'PRONTO', 'NAO_CADASTRADO', 'OUTRO');

-- AlterTable
ALTER TABLE "credenciamentos_starlink" ADD COLUMN "segmento" "SegmentoStarlink",
ADD COLUMN "situacao_cadastro" "SituacaoCadastroStarlink",
ADD COLUMN "situacao_cadastro_obs" TEXT,
ADD COLUMN "trabalha_telecom" BOOLEAN;

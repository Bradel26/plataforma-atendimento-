-- Starlink: origem do lead e faixa de potencial (filtros do follow-up, como no site de prospeccao).
-- So aditiva: dois tipos novos e duas colunas anulaveis.

-- CreateEnum
CREATE TYPE "OrigemLeadStarlink" AS ENUM ('INDICACAO', 'EVENTO', 'INBOUND_SITE', 'PROSPECCAO_ATIVA', 'FORMULARIO', 'VSM');

-- CreateEnum
CREATE TYPE "FaixaPotencialStarlink" AS ENUM ('MAIS_10', 'MAIS_20', 'MAIS_30', 'MAIS_40', 'MAIS_50', 'MAIS_60', 'MAIS_70', 'MAIS_80', 'MAIS_90', 'MAIS_100');

-- AlterTable
ALTER TABLE "credenciamentos_starlink" ADD COLUMN "origem_lead" "OrigemLeadStarlink",
ADD COLUMN "faixa_potencial" "FaixaPotencialStarlink";

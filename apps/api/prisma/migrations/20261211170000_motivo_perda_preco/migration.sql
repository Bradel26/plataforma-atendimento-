-- Motivo de perda "Preço" do site de prospecção (antes o espelho gravava "Outro" e perdia a informação).
-- A regravação diária das 3h do espelho corrige os cartões que já estão com "Outro".
ALTER TYPE "MotivoPerdaStarlink" ADD VALUE IF NOT EXISTS 'PRECO' BEFORE 'OUTRO';

-- Origem do contato nas 7 opções do site de prospecção (manual 2.2). Antes, "Prospecção comercial
-- (consultor)", "Prospecção automática sistema" e "Rota/visita presencial" viravam "Prospecção ativa".
-- Os valores novos só podem ser usados depois do commit: a migração seguinte preenche os dados.
ALTER TYPE "OrigemLeadStarlink" ADD VALUE IF NOT EXISTS 'PROSPECCAO_CONSULTOR';
ALTER TYPE "OrigemLeadStarlink" ADD VALUE IF NOT EXISTS 'PROSPECCAO_SISTEMA';
ALTER TYPE "OrigemLeadStarlink" ADD VALUE IF NOT EXISTS 'ROTA_VISITA';

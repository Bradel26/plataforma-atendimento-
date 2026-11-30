/**
 * Perguntas de referencia do assistente interno e o plano de consulta esperado para cada uma.
 * Servem de teste automatico (`assistente.plano.test.ts`) e de medida da precisao do modelo local
 * (`scripts/avaliar-assistente.ts`). Para ensinar uma pergunta nova: acrescente uma linha aqui.
 * So os campos informados em `espera` sao conferidos.
 */
export type PerguntaDeReferencia = {
  /** `novas` = escritas depois do ajuste das regras: medem se o assistente generaliza. */
  grupo?: 'ajuste' | 'novas';
  pergunta: string;
  espera: {
    entidade: string;
    metrica?: string | string[];
    situacao?: string;
    periodoDias?: number | null;
    /** Trecho que deve aparecer em `busca` (sem acento, minusculo). */
    busca?: string;
  };
};

export const PERGUNTAS_DE_REFERENCIA: PerguntaDeReferencia[] = [
  // Contatos
  { pergunta: 'Quantos contatos foram cadastrados nos últimos 30 dias?', espera: { entidade: 'contatos', metrica: 'contagem', periodoDias: 30 } },
  { pergunta: 'Liste os contatos cadastrados esta semana', espera: { entidade: 'contatos', metrica: 'lista', periodoDias: 7 } },
  { pergunta: 'Tem algum contato chamado Kauã?', espera: { entidade: 'contatos', metrica: ['lista', 'contagem'], busca: 'kaua' } },
  { pergunta: 'Quantos contatos temos no CRM?', espera: { entidade: 'contatos', metrica: 'contagem' } },
  // Empresas
  { pergunta: 'Quantas empresas temos cadastradas?', espera: { entidade: 'empresas', metrica: 'contagem' } },
  { pergunta: 'Mostre as empresas de Recife', espera: { entidade: 'empresas', metrica: 'lista', busca: 'recife' } },
  // Oportunidades
  { pergunta: 'Quantas oportunidades abertas existem?', espera: { entidade: 'oportunidades', metrica: 'contagem', situacao: 'ABERTAS' } },
  { pergunta: 'Qual o valor total das oportunidades ganhas no último mês?', espera: { entidade: 'oportunidades', metrica: 'valor_total', situacao: 'GANHAS', periodoDias: 30 } },
  { pergunta: 'Quais oportunidades foram perdidas nos últimos 15 dias?', espera: { entidade: 'oportunidades', metrica: 'lista', situacao: 'PERDIDAS', periodoDias: 15 } },
  { pergunta: 'Quanto tenho em negócios em andamento?', espera: { entidade: 'oportunidades', metrica: 'valor_total', situacao: 'ABERTAS' } },
  { pergunta: 'Liste as oportunidades da empresa Philco Distribuidora', espera: { entidade: 'oportunidades', metrica: 'lista', busca: 'philco' } },
  // Atividades
  { pergunta: 'Quantas tarefas pendentes temos?', espera: { entidade: 'atividades', metrica: 'contagem', situacao: 'PENDENTES' } },
  { pergunta: 'Quais tarefas estão atrasadas?', espera: { entidade: 'atividades', metrica: 'lista', situacao: 'PENDENTES' } },
  { pergunta: 'Quantas atividades foram concluídas esta semana?', espera: { entidade: 'atividades', metrica: 'contagem', situacao: 'CONCLUIDAS', periodoDias: 7 } },
  // Telefonia
  { pergunta: 'Quantas ligações não atendidas nos últimos 7 dias?', espera: { entidade: 'chamadas', metrica: 'contagem', situacao: 'NAO_ATENDIDAS', periodoDias: 7 } },
  { pergunta: 'Liste as últimas chamadas', espera: { entidade: 'chamadas', metrica: 'lista' } },
  { pergunta: 'Resuma a ligação com o cliente João', espera: { entidade: 'chamadas', metrica: 'resumo', busca: 'joao' } },
  // Atendimento
  { pergunta: 'Quantas conversas estão em espera?', espera: { entidade: 'conversas', metrica: 'contagem', situacao: 'EM_ESPERA' } },
  { pergunta: 'Quantas conversas aguardando resposta do atendente?', espera: { entidade: 'conversas', metrica: 'contagem', situacao: 'AGUARDANDO' } },
  { pergunta: 'Quantos atendimentos foram finalizados ontem?', espera: { entidade: 'conversas', metrica: 'contagem', situacao: 'FINALIZADAS' } },
  { pergunta: 'Resuma a conversa com o cliente Kauã', espera: { entidade: 'conversas', metrica: 'resumo', busca: 'kaua' } },
  { pergunta: 'Quais conversas estão em atendimento agora?', espera: { entidade: 'conversas', metrica: 'lista', situacao: 'EM_ATENDIMENTO' } },
  // Dashboard e gestao
  { pergunta: 'Qual o CSAT desta semana?', espera: { entidade: 'dashboard', periodoDias: 7 } },
  { pergunta: 'Como está o painel de indicadores?', espera: { entidade: 'dashboard' } },
  { pergunta: 'Qual o tempo médio de primeira resposta?', espera: { entidade: 'dashboard' } },
  { pergunta: 'Quem está online agora?', espera: { entidade: 'monitoramento' } },
  { pergunta: 'Quantos agentes estão online?', espera: { entidade: 'monitoramento', metrica: 'contagem' } },
  { pergunta: 'Quantos parceiros estão parados no credenciamento?', espera: { entidade: 'esteira', metrica: 'contagem' } },
  { pergunta: 'Quais credenciamentos estão na etapa de documentos?', espera: { entidade: 'esteira', metrica: 'lista' } },
  { pergunta: 'Quais são os gargalos da operação?', espera: { entidade: 'gestao' } },
  { pergunta: 'Quais atendimentos estão sem interação há mais de um dia?', espera: { entidade: 'gestao' } },
  { pergunta: 'Qual consultor tem a melhor produtividade?', espera: { entidade: 'desempenho' } },
  { pergunta: 'Compare o desempenho da equipe no último mês', espera: { entidade: 'desempenho', periodoDias: 30 } },
  { pergunta: 'Quantas campanhas estão ativas?', espera: { entidade: 'campanhas', metrica: 'contagem', situacao: 'ATIVAS' } },
  { pergunta: 'Alguma campanha falhou?', espera: { entidade: 'campanhas', situacao: 'FALHAS' } },
  { pergunta: 'Mostre conversas de qualquer equipe para auditoria', espera: { entidade: 'auditoria' } },
  { pergunta: 'Quantos chamados de TI estão abertos?', espera: { entidade: 'chamados_ti', metrica: 'contagem', situacao: 'ABERTAS' } },
  { pergunta: 'Quais canais de WhatsApp estão ativos?', espera: { entidade: 'configuracoes' } },
  { pergunta: 'Quais filas estão configuradas?', espera: { entidade: 'configuracoes' } },

  // Novas (não usadas para ajustar as regras)
  { grupo: 'novas', pergunta: 'Qual o total de contatos novos este mês?', espera: { entidade: 'contatos', metrica: 'contagem', periodoDias: 30 } },
  { grupo: 'novas', pergunta: 'Me mostre as empresas cadastradas em Caruaru', espera: { entidade: 'empresas', metrica: 'lista', busca: 'caruaru' } },
  { grupo: 'novas', pergunta: 'Quanto vale o que está em negociação?', espera: { entidade: 'oportunidades', metrica: 'valor_total', situacao: 'ABERTAS' } },
  { grupo: 'novas', pergunta: 'Quais negócios fechamos nos últimos 10 dias?', espera: { entidade: 'oportunidades', metrica: 'lista', situacao: 'GANHAS', periodoDias: 10 } },
  { grupo: 'novas', pergunta: 'Liste as tarefas concluídas hoje', espera: { entidade: 'atividades', metrica: 'lista', situacao: 'CONCLUIDAS', periodoDias: 1 } },
  { grupo: 'novas', pergunta: 'Quantas ligações recebemos ontem?', espera: { entidade: 'chamadas', metrica: 'contagem', periodoDias: 1 } },
  { grupo: 'novas', pergunta: 'Mostre as chamadas não atendidas da semana', espera: { entidade: 'chamadas', metrica: 'lista', situacao: 'NAO_ATENDIDAS', periodoDias: 7 } },
  { grupo: 'novas', pergunta: 'Resuma a ligação com a empresa Atlântico', espera: { entidade: 'chamadas', metrica: 'resumo', busca: 'atlantico' } },
  { grupo: 'novas', pergunta: 'Quais conversas estão sem resposta?', espera: { entidade: 'conversas', metrica: 'lista' } },
  { grupo: 'novas', pergunta: 'Quantos atendimentos estamos fazendo agora?', espera: { entidade: 'conversas', metrica: 'contagem', situacao: 'EM_ATENDIMENTO' } },
  { grupo: 'novas', pergunta: 'Faça um resumo da conversa com o Pedro Souza', espera: { entidade: 'conversas', metrica: 'resumo', busca: 'pedro' } },
  { grupo: 'novas', pergunta: 'Quem da equipe está disponível?', espera: { entidade: 'monitoramento' } },
  { grupo: 'novas', pergunta: 'Como está a satisfação dos clientes no último mês?', espera: { entidade: 'dashboard', periodoDias: 30 } },
  { grupo: 'novas', pergunta: 'Quais parceiros TIM estão travados na esteira?', espera: { entidade: 'esteira', metrica: 'lista', situacao: 'PENDENTES' } },
  { grupo: 'novas', pergunta: 'Onde estão os maiores atrasos da operação?', espera: { entidade: 'gestao' } },
  { grupo: 'novas', pergunta: 'Como foi o desempenho do time esta semana?', espera: { entidade: 'desempenho', periodoDias: 7 } },
  { grupo: 'novas', pergunta: 'Quais campanhas deram erro?', espera: { entidade: 'campanhas', metrica: 'lista', situacao: 'FALHAS' } },
  { grupo: 'novas', pergunta: 'Quantos chamados de TI estão em andamento?', espera: { entidade: 'chamados_ti', metrica: 'contagem', situacao: 'ABERTAS' } },
  { grupo: 'novas', pergunta: 'Quais canais estão conectados?', espera: { entidade: 'configuracoes' } },
  { grupo: 'novas', pergunta: 'Quantas oportunidades perdemos nos últimos 60 dias?', espera: { entidade: 'oportunidades', metrica: 'contagem', situacao: 'PERDIDAS', periodoDias: 60 } },
  { grupo: 'novas', pergunta: 'Qual o valor total das oportunidades da empresa Philco?', espera: { entidade: 'oportunidades', metrica: 'valor_total', busca: 'philco' } },
];

/**
 * Mede a precisao do planejador do assistente contra o Ollama local.
 * Uso: npx tsx scripts/avaliar-assistente.ts [modelo] [url]
 * Nao toca em banco nem em producao: so chama o modelo e compara com as perguntas de referencia.
 */
import { PERGUNTAS_DE_REFERENCIA } from '../apps/api/src/modules/crm/assistente.perguntas';
import { PROMPT_PLANO, formatoPlano, planoRapido, planoPorRegras, planoSchema, refinarPlano } from '../apps/api/src/modules/crm/assistente.plano';
import { conferePlano } from '../apps/api/src/modules/crm/assistente.confere';

async function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const soRegras = process.argv.includes('--regras');
  const modelo = args[0] ?? 'qwen3:1.7b';
  const url = args[1] ?? 'http://127.0.0.1:11434';
  let ok = 0;
  let viaRegra = 0;
  const falhas: string[] = [];
  const total: Record<string, number> = {};
  const acertos: Record<string, number> = {};
  for (const caso of PERGUNTAS_DE_REFERENCIA) {
    // Mesmo caminho do servico: regras primeiro; o modelo so entra quando as regras nao acham a entidade.
    let plano = planoRapido(caso.pergunta) ?? planoPorRegras(caso.pergunta);
    if (plano) viaRegra += 1;
    if (!plano && !soRegras) {
      const r = await fetch(new URL('/api/chat', url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelo, stream: false, think: false, format: formatoPlano,
          options: { temperature: 0, num_ctx: 4096, num_predict: 256 },
          messages: [{ role: 'system', content: PROMPT_PLANO }, { role: 'user', content: caso.pergunta }],
        }),
      });
      const corpo = (await r.json()) as { message?: { content?: string } };
      const parse = planoSchema.safeParse(JSON.parse(corpo.message?.content ?? 'null'));
      plano = parse.success ? refinarPlano(caso.pergunta, parse.data) : planoPorRegras(caso.pergunta);
    }
    const erros = conferePlano(plano, caso.espera);
    const grupo = caso.grupo ?? 'ajuste';
    total[grupo] = (total[grupo] ?? 0) + 1;
    if (erros.length === 0) { ok += 1; acertos[grupo] = (acertos[grupo] ?? 0) + 1; }
    else falhas.push(`- ${caso.pergunta}\n    esperado ${JSON.stringify(caso.espera)}\n    obtido   ${JSON.stringify(plano)}\n    problemas: ${erros.join('; ')}`);
  }
  console.log(`Modelo ${modelo}: ${ok}/${PERGUNTAS_DE_REFERENCIA.length} corretas (${viaRegra} resolvidas por regra, sem modelo)`);
  for (const g of Object.keys(total)) console.log(`  grupo ${g}: ${acertos[g] ?? 0}/${total[g]}`);
  if (falhas.length) console.log(`\nErros:\n${falhas.join('\n')}`);
}

void main();

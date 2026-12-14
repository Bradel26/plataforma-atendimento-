/**
 * Filtra a base pública de CNPJs da Receita Federal para a Prospecção do Campo
 * Starlink (roda na máquina de quem prepara a importação, nunca no servidor).
 *
 * Os arquivos vêm zipados de
 * https://arquivos.receitafederal.gov.br/index.php/s/gn672Ad4CF8N6TK (Dados/Cadastros/CNPJ/AAAA-MM).
 * O CSV entra pela entrada padrão (`unzip -p`), em latin1, separado por ";":
 *
 *   unzip -p Municipios.zip > municipios.csv
 *   for i in 0 1 2 3 4 5 6 7 8 9; do
 *     unzip -p Estabelecimentos$i.zip | npx tsx src/cli/receita-filtrar.ts estabelecimentos municipios.csv >> estab.jsonl
 *   done
 *   for i in 0 1 2 3 4 5 6 7 8 9; do
 *     unzip -p Empresas$i.zip | npx tsx src/cli/receita-filtrar.ts empresas estab.jsonl >> empresas.jsonl
 *   done
 *   npx tsx src/cli/receita-filtrar.ts juntar estab.jsonl empresas.jsonl > receita.json
 *
 * Regras (CNAEs, estados, situação ativa) em `modules/campo/prospeccao/receita.ts`.
 */
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { consertarAcentos, lerEstabelecimento, type EmpresaReceita } from '../modules/campo/prospeccao/receita';

/** Uma linha do CSV da Receita: campos entre aspas, separados por ";", aspas dobradas por dentro. */
export function camposDaLinha(linha: string): string[] {
  const campos: string[] = [];
  let atual = '';
  let entreAspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i]!;
    if (entreAspas) {
      if (ch === '"' && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else if (ch === '"') entreAspas = false;
      else atual += ch;
    } else if (ch === '"') entreAspas = true;
    else if (ch === ';') {
      campos.push(atual);
      atual = '';
    } else atual += ch;
  }
  campos.push(atual);
  return campos;
}

async function* linhas(origem: NodeJS.ReadableStream & { setEncoding?: (e: BufferEncoding) => unknown }) {
  origem.setEncoding?.('latin1');
  for await (const l of createInterface({ input: origem, crlfDelay: Infinity })) if (l) yield l;
}

async function estabelecimentos(arquivoMunicipios: string) {
  const municipios = new Map(
    readFileSync(arquivoMunicipios, 'latin1')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => camposDaLinha(l) as [string, string]),
  );
  let lidas = 0;
  let achadas = 0;
  for await (const l of linhas(process.stdin)) {
    lidas++;
    const e = lerEstabelecimento(camposDaLinha(l), municipios);
    if (!e) continue;
    achadas++;
    process.stdout.write(`${JSON.stringify(e)}\n`);
  }
  process.stderr.write(`estabelecimentos: ${lidas} lidos, ${achadas} de interesse\n`);
}

async function empresas(arquivoEstab: string) {
  const basicos = new Set<string>();
  for await (const l of linhas(createReadStream(arquivoEstab))) basicos.add((JSON.parse(l) as { cnpj: string }).cnpj.slice(0, 8));
  let achadas = 0;
  for await (const l of linhas(process.stdin)) {
    const basico = l.slice(1, 9);
    if (!basicos.has(basico)) continue;
    const c = camposDaLinha(l);
    achadas++;
    process.stdout.write(`${JSON.stringify({ basico: c[0], razaoSocial: consertarAcentos((c[1] ?? '').trim()) })}\n`);
  }
  process.stderr.write(`empresas: ${achadas} razões sociais\n`);
}

async function juntar(arquivoEstab: string, arquivoEmpresas: string) {
  const razao = new Map<string, string>();
  for await (const l of linhas(createReadStream(arquivoEmpresas))) {
    const r = JSON.parse(l) as { basico: string; razaoSocial: string };
    razao.set(r.basico, r.razaoSocial);
  }
  const saida: EmpresaReceita[] = [];
  for await (const l of linhas(createReadStream(arquivoEstab))) {
    const e = JSON.parse(l) as Omit<EmpresaReceita, 'razaoSocial'>;
    saida.push({ ...e, razaoSocial: razao.get(e.cnpj.slice(0, 8)) ?? '' });
  }
  process.stdout.write(JSON.stringify(saida));
  process.stderr.write(`juntar: ${saida.length} empresas, ${saida.filter((e) => !e.razaoSocial).length} sem razão social\n`);
}

const [comando, a, b] = process.argv.slice(2);
const execucao =
  comando === 'estabelecimentos' && a ? estabelecimentos(a) :
  comando === 'empresas' && a ? empresas(a) :
  comando === 'juntar' && a && b ? juntar(a, b) :
  Promise.reject(new Error('uso: receita-filtrar estabelecimentos <municipios.csv> | empresas <estab.jsonl> | juntar <estab.jsonl> <empresas.jsonl>'));
execucao.catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});

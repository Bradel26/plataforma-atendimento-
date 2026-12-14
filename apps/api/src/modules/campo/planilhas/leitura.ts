/**
 * Leitura das planilhas da pasta de rede (Matriz\Back office\Dep): o
 * consolidado oficial (.xlsm) e a Vivensis_Instaladores_Status_Bradel (.xlsx).
 * Sem banco, testável em memória.
 *
 * O arquivo vem do agente num computador da Bradel; mesmo assim é um ZIP de fora:
 * antes do exceljs, o conteúdo é medido descompactando de verdade, com teto
 * (`medirDescompactado`, o mesmo da importação da Esteira). Os comentários de
 * célula são retirados antes de abrir: a planilha Vivensis os grava com caminho
 * absoluto ("/xl/comments/comment1.xml"), que o exceljs 4.4 não resolve e
 * quebra a leitura inteira. Comentário não é dado da sincronização.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { badRequest } from '../../../lib/errors';
import { celulaDaPlanilha, tamanhoDescompactadoDoZip } from '../../esteira/planilhas';
import { medirDescompactado } from '../../esteira/leituraPlanilha';

/** As duas planilhas juntas ficam em ~600 KB; o teto é folgado. */
export const LIMITE_ARQUIVO_BYTES = 15 * 1024 * 1024;
const LIMITE_DESCOMPACTADO = 80 * 1024 * 1024;
/** Linhas percorridas por aba (inclusive vazias com fórmula: o consolidado tem ~160 delas). */
const LIMITE_LINHAS_LIDAS = 20_000;
const LIMITE_COLUNAS = 200;
const LIMITE_CELULA = 10_000;

const ilegivel = (nome: string) => badRequest(`Não foi possível ler a planilha "${nome}"`);

/** Cabeçalho comparável: sem acento, caixa, espaço repetido nem espaço nas pontas. */
export function chaveDoCabecalho(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tira as relações de comentário (e o desenho VML deles) das abas. Devolve o ZIP regravado. */
export async function semComentarios(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  let mexeu = false;
  for (const nome of Object.keys(zip.files)) {
    if (/^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(nome)) {
      const xml = await zip.file(nome)!.async('string');
      const limpo = xml.replace(/<Relationship\b[^>]*Type="[^"]*\/(?:comments|vmlDrawing)"[^>]*\/>/g, '');
      if (limpo !== xml) {
        zip.file(nome, limpo);
        mexeu = true;
      }
    } else if (/^xl\/worksheets\/[^/]+\.xml$/.test(nome)) {
      const xml = await zip.file(nome)!.async('string');
      const limpo = xml.replace(/<legacyDrawing\b[^>]*\/>/g, '');
      if (limpo !== xml) {
        zip.file(nome, limpo);
        mexeu = true;
      }
    }
  }
  return mexeu ? zip.generateAsync({ type: 'nodebuffer' }) : buffer;
}

/** Abre o livro com os tetos da importação. Erro de leitura vira 400 com o nome do arquivo. */
export async function abrirLivro(arquivo: { buffer: Buffer; nome: string }): Promise<ExcelJS.Workbook> {
  if (arquivo.buffer.length > LIMITE_ARQUIVO_BYTES) throw badRequest(`A planilha "${arquivo.nome}" passa de 15 MB`);
  const declarado = tamanhoDescompactadoDoZip(arquivo.buffer);
  if (declarado == null) throw ilegivel(arquivo.nome);
  if (declarado > LIMITE_DESCOMPACTADO) throw badRequest(`A planilha "${arquivo.nome}" é grande demais`);
  const { resultado } = await medirDescompactado(arquivo.buffer, LIMITE_DESCOMPACTADO);
  if (resultado === 'GRANDE') throw badRequest(`A planilha "${arquivo.nome}" é grande demais`);
  if (resultado === 'INVALIDO') throw ilegivel(arquivo.nome);
  const livro = new ExcelJS.Workbook();
  try {
    await livro.xlsx.load((await semComentarios(arquivo.buffer)) as unknown as ExcelJS.Buffer);
  } catch {
    throw ilegivel(arquivo.nome);
  }
  return livro;
}

/** Linha de dados: número na planilha e valores pelo cabeçalho normalizado (`chaveDoCabecalho`). */
export type LinhaDaAba = { numero: number; valores: Record<string, string> };

/**
 * A aba pelo nome (sem caixa/acento). O cabeçalho é a primeira linha com valor
 * (a "Evolução-vsm" tem título antes; as abas lidas aqui começam na 1). Linhas
 * sem nenhum valor (só fórmula vazia) são puladas. Aba ausente → null.
 */
export function lerAba(livro: ExcelJS.Workbook, nome: string): LinhaDaAba[] | null {
  const alvo = chaveDoCabecalho(nome);
  const aba = livro.worksheets.find((w) => chaveDoCabecalho(w.name) === alvo);
  if (!aba) return null;
  const colunas: Array<{ indice: number; chave: string }> = [];
  const linhas: LinhaDaAba[] = [];
  let lidas = 0;
  const celula = (v: unknown) => {
    const t = celulaDaPlanilha(v);
    if (t.length > LIMITE_CELULA) throw badRequest(`Uma célula da aba "${aba.name}" passa de ${LIMITE_CELULA} caracteres`);
    return t;
  };
  aba.eachRow({ includeEmpty: true }, (row) => {
    lidas += 1;
    if (lidas > LIMITE_LINHAS_LIDAS) throw badRequest(`A aba "${aba.name}" passa de ${LIMITE_LINHAS_LIDAS} linhas`);
    if (row.cellCount > LIMITE_COLUNAS) throw badRequest(`A aba "${aba.name}" passa de ${LIMITE_COLUNAS} colunas`);
    if (!colunas.length) {
      if (!row.hasValues) return;
      row.eachCell({ includeEmpty: false }, (c, indice) => {
        const chave = chaveDoCabecalho(celula(c.value));
        if (chave && !colunas.some((x) => x.chave === chave)) colunas.push({ indice, chave });
      });
      return;
    }
    const valores = Object.fromEntries(colunas.map((c) => [c.chave, celula(row.getCell(c.indice).value)]));
    if (Object.values(valores).some((v) => v !== '')) linhas.push({ numero: row.number, valores });
  });
  return linhas;
}

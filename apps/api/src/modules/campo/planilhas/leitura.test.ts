import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { abrirLivro, chaveDoCabecalho, lerAba } from './leitura';

/*
 * Leitura das planilhas da pasta de rede. A Vivensis_Instaladores_Status_Bradel
 * grava o comentário da aba com caminho absoluto ("/xl/comments/comment1.xml"),
 * o que derruba o exceljs 4.4 inteiro: a leitura tira os comentários antes.
 */

async function livroDeTeste(): Promise<Buffer> {
  const livro = new ExcelJS.Workbook();
  const ins = livro.addWorksheet('Instaladoras-wfm');
  ins.addRow(['Base', 'CNPJ', 'Nome do Contato']);
  ins.addRow(['TO', '24.144.946/0001-90', 'Aline']);
  const cap = livro.addWorksheet('Capilaridade-vsm');
  cap.addRow(['UF', 'ID Parceiro', 'Município ', 'Vendas Concluídas']);
  cap.addRow(['GO', 99, 'APARECIDA', 1]);
  cap.addRow([]);
  cap.addRow(['TO', { formula: '1+1', result: 2 }, 'PIUM', null]);
  cap.getCell('A1').note = 'comentário';
  return Buffer.from(await livro.xlsx.writeBuffer());
}

/** Regrava as relações de comentário com caminho absoluto, como a planilha Vivensis vem. */
async function comCaminhoAbsoluto(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  for (const nome of Object.keys(zip.files).filter((n) => /^xl\/worksheets\/_rels\/.+\.rels$/.test(n))) {
    const xml = await zip.file(nome)!.async('string');
    zip.file(nome, xml.replace(/Target="\.\.\/(comments\d*\.xml|drawings\/vmlDrawing\d*\.vml)"/g, 'Target="/xl/$1"'));
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('leitura das planilhas da pasta de rede', () => {
  it('cabeçalho comparável sem acento, caixa e espaço sobrando', () => {
    expect(chaveDoCabecalho('  Nome do Proprietario ')).toBe('nome do proprietario');
    expect(chaveDoCabecalho('Município')).toBe('municipio');
  });

  it('o exceljs sozinho não abre a planilha com comentário em caminho absoluto; a leitura abre', async () => {
    const buffer = await comCaminhoAbsoluto(await livroDeTeste());
    await expect(new ExcelJS.Workbook().xlsx.load(buffer as unknown as ExcelJS.Buffer)).rejects.toThrow();
    const livro = await abrirLivro({ buffer, nome: 'Vivensis.xlsx' });
    expect(lerAba(livro, 'capilaridade-VSM')).toEqual([
      { numero: 2, valores: { uf: 'GO', 'id parceiro': '99', municipio: 'APARECIDA', 'vendas concluidas': '1' } },
      { numero: 4, valores: { uf: 'TO', 'id parceiro': '2', municipio: 'PIUM', 'vendas concluidas': '' } },
    ]);
    expect(lerAba(livro, 'Instaladoras-wfm')).toHaveLength(1);
    expect(lerAba(livro, 'Lead Bradel')).toBeNull();
  });

  it('arquivo que não é planilha vira 400 com o nome dele', async () => {
    await expect(abrirLivro({ buffer: Buffer.from('não sou zip'), nome: 'consolidado.xlsm' })).rejects.toMatchObject({ status: 400, message: expect.stringContaining('consolidado.xlsm') });
  });
});

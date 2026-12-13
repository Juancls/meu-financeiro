import { describe, it, expect } from 'vitest';
import { normalizeDescription } from '../normalize';

describe('normalizeDescription — 30+ pares reais de extratos e compras no crédito', () => {
  it.each([
    // Itaú novo (5 colunas)
    ['COMPRA DÉBITO - MERCADO BIG COMERCIO D', 'mercado big comercio'],
    ['PAGAMENTO DE PIX QR CODE - MERCADO BIG COMERCIO DE ALIMENTOS LTDA', 'mercado big comercio'],
    ['COMPRA DÉBITO - CANTINA SERRA & SOARES', 'cantina serra soares'],
    ['COMPRA DÉBITO - GELO MEL LOJA 4', 'gelo mel loja'],
    ['PAGAMENTO DE PIX QR CODE - NUUVEM LTDA', 'nuuvem ltda'],
    ['COMPRA DÉBITO - 1A99', '1a99'],
    ['SALÁRIO - W W W DISTRIBUIDORA E IMPORTAD', 'distribuidora importad'],
    ['PAGAMENTO DE PIX QR CODE - IMPACTO TELECOMUNICACOES', 'impacto telecomunicacoes'],
    ['PAGAMENTO DE PIX QR CODE - PIX MARKETPLACE', 'pix marketplace'],
    ['COMPRA DÉBITO - Q MARIA SUSHI E RESTAU', 'q maria sushi'],
    ['COMPRA DÉBITO - CAFETERIA CARLOS I LTD', 'cafeteria carlos ltd'],
    ['COMPRA DÉBITO - ONOSSORESTAURANTE', 'onossorestaurante'],
    ['PAGAMENTO DE PIX QR CODE - BUSON VIAGENS LTDA', 'buson viagens ltda'],
    ['PAGAMENTO DE PIX QR CODE - PONTO DA ESFIHA', 'ponto da esfiha'],
    ['PAGAMENTO DE PIX QR CODE - O NOSSO RESTAURANTE LTDA', 'o nosso restaurante'],
    ['PAGAMENTO DE PIX QR CODE - PAGSEGURO INTERNATIONAL', 'pagseguro international'],
    ['COMPRA DÉBITO - IFD*51.921.944 FILIPE', 'ifood filipe'],
    ['COMPRA DÉBITO - IFD*40.347.624 JORGE J', 'ifood jorge'],
    ['PAGAMENTO DE BOLETO - MOTTA FRETAMENTO E TURISMO LTDA', 'motta fretamento turismo'],
    ['PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M', 'fatura paga itau'],
    ['PAGAMENTO DE IMPOSTO - IOF 32001209', 'iof'],
    ['SAÍDA - JUROS LIMITE DA CONTA', 'juros limite da'],
    ['SAQUE - SAQUE BANCO24H 270730820', 'banco24h'],
    // Itaú antigo (4 colunas com datas coladas)
    ['PAY CANTI 08/10', 'canti'],
    ['PAY MERCA 15/09', 'merca'],
    ['PAY GELO 08/10', 'gelo'],
    ['PIX QRS UBER DO BRA05/09', 'uber do bra'],
    ['PIX QRS TELEFONICA 09/10', 'telefonica'],
    ['PIX QRS NUUVEM LTDA18/09', 'nuuvem ltda'],
    ['PAG BOLETO MOTTA FRETAMENTO E TURISMO L', 'motta fretamento turismo'],
    // Banco Inter
    ['Compra no debito: "No estabelecimento BURGER KING"', 'burger king'],
    ['Compra no debito: "No estabelecimento FROGWAY*DROGARIA CAMPE"', 'drogaria campe'],
    ['Compra no debito: "No estabelecimento HAMASAKI ALIMENTOS"', 'hamasaki alimentos'],
    ['Compra no debito: "No estabelecimento VALE DA COSTELA RESTA"', 'vale da costela'],
    ['Pix enviado: "Cp :14796606-Buson Viagens LTDA"', 'buson viagens ltda'],
    ['Pix enviado: "Cp :90400888-MOOZ SOLUCOES FINANCEIRAS LTDA"', 'mooz solucoes financeiras'],
    // Compras no crédito (Fase 5) e ruído de cidade/UF, maquininha e parcela
    ['PAG*Padaria Real 02/10 SAO PAULO SP', 'padaria real'],
    ['MP *SHOPEE BRASIL CAMPINAS SP', 'shopee brasil'],
    ['SUMUP*CAFE CENTRAL 14:35', 'cafe central'],
    ['Uber Trip 03/12', 'uber trip'],
  ])('normaliza "%s" -> "%s"', (raw, expectedKey) => {
    const res = normalizeDescription(raw);
    expect(res.key).toBe(expectedKey);
    expect(res.display.length).toBeGreaterThan(0);
  });

  it('trata Pix para pessoa física com chave "pix <nome>" e isPersonalPix = true', () => {
    const r1 = normalizeDescription('PIX ENVIADO - JOAO SILVA');
    expect(r1.key).toBe('pix joao silva');
    expect(r1.isPersonalPix).toBe(true);
    expect(r1.display).toBe('Pix Joao Silva');

    const r2 = normalizeDescription('Pix recebido: "Cp :00360305-MARIA DE SOUZA"');
    expect(r2.key).toBe('pix maria souza');
    expect(r2.isPersonalPix).toBe(true);

    // Pix para empresa (LTDA / Soluções) NÃO é pessoa física
    const r3 = normalizeDescription('Pix enviado: "Cp :14796606-Buson Viagens LTDA"');
    expect(r3.isPersonalPix).toBe(false);
  });

  it('não remove cidade/UF se não sobrar nenhuma palavra antes', () => {
    const res = normalizeDescription('CAMPINAS SP');
    expect(res.key).toBe('campinas');
  });
});

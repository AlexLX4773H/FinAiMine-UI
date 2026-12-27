// @vitest-environment node
// Every file here is made up: public ISINs, invented quantities and costs.
import { describe, expect, it } from 'vitest';
import { utils, write, type BookType } from 'xlsx';
import brokerTable from './fixtures/broker-table.pdf?inline';
import dematStatement from './fixtures/demat-statement.pdf?inline';
import fundStatement from './fixtures/fund-statement.pdf?inline';
import letter from './fixtures/letter.pdf?inline';
import noText from './fixtures/no-text.pdf?inline';
import { matchHeader, normaliseHeading } from './headings';
import { readNumber } from './numbers';
import { readFile } from './readFile';
import type { Cell, FileHoldings, ReadOutcome } from './types';

const bufferOf = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;
const text = (body: string) => readFile({ name: 'file.csv', bytes: bufferOf(new TextEncoder().encode(body)) });
/** A fixture arrives as a `data:` address. */
const pdf = (address: string, password?: string) =>
  readFile({ name: 'file.pdf', bytes: bufferOf(Uint8Array.from(atob(address.split(',')[1]), (c) => c.charCodeAt(0))), password });

function book(sheets: Record<string, Cell[][]>, bookType: BookType = 'xlsx') {
  const wb = utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), name);
  const bytes = write(wb, { type: 'array', bookType }) as ArrayBuffer;
  return readFile({ name: `file.${bookType}`, bytes });
}

function holdings(outcome: ReadOutcome): FileHoldings {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome.holdings;
}

const brief = (outcome: ReadOutcome) => holdings(outcome).rows.map((r) => [r.isin || r.symbol || r.name, r.quantity, r.cost]);

describe('figures', () => {
  it.each([
    ['1,23,456.78', 123456.78],
    ['123,456.78', 123456.78],
    ['₹ 1,250.00', 1250],
    ['Rs. 99.5', 99.5],
    ['250/-', 250],
    ['(1,200.50)', -1200.5],
    ['\u221212', -12],
    ['+4', 4],
    ['.5', 0.5],
    [42, 42],
  ])('reads %s', (cell, value) => expect(readNumber(cell)).toBe(value));

  it.each(['', '-', 'N/A', '1.234,56', '12 May', '1,2,3', '10%', 'RELIANCE', null])('does not guess at %s', (cell) =>
    expect(readNumber(cell)).toBeNull(),
  );
});

describe('headings', () => {
  it('ignores case, punctuation and the currency', () => {
    expect(normaliseHeading('Avg. Cost (₹)')).toBe('avg cost');
    expect(normaliseHeading('Invested Value (Rs.)')).toBe('invested value');
  });

  it('prefers the full quantity over what is free to sell', () => {
    const { columns } = matchHeader(['ISIN', 'Free Balance', 'Current Balance', 'Quantity Pledged']);
    expect(columns).toMatchObject({ isin: 0, available: 1, quantity: 2, pledged: [3] });
  });
});

describe('spreadsheets and CSV', () => {
  it('reads a Kite export', async () => {
    const outcome = await text(
      '"Instrument","Qty.","Avg. cost","LTP","Invested","Cur. val","P&L","Net chg.","Day chg."\n' +
        '"RELIANCE",10,1200.5,1450,12005,14500,2495,20.78,0.5\n"M&M",3,2900,3100,8700,9300,600,6.9,-1\n',
    );
    expect(holdings(outcome).rows[0]).toMatchObject({ row: 1, where: 'Row 2', symbol: 'RELIANCE', quantity: 10, cost: 12005 });
    expect(brief(outcome)[1]).toEqual(['M&M', 3, 8700]);
  });

  it('reads a Zerodha Console workbook once, and adds pledged shares', async () => {
    const head = ['Symbol', 'ISIN', 'Sector', 'Quantity Available', 'Quantity Discrepant', 'Quantity Long Term', 'Quantity Pledged (Margin)', 'Quantity Pledged (Loan)', 'Average Price', 'Previous Closing Price'];
    const above: Cell[][] = [[null, 'Client ID', 'AB0000'], [null, 'Equity Holdings Statement as on 2026-12-24'], []];
    const stock: Cell[] = ['INFY', 'INE009A01021', 'IT', 20, 0, 20, 5, 0, 1400, 1600];
    const fund: Cell[] = ['PARAG PARIKH FLEXI CAP FUND - DIRECT PLAN', 'INF879O01027', 'Equity', 100.123, 0, 0, 0, 0, 60, 90];
    const outcome = await book({
      Combined: [...above, head, stock, fund],
      Equity: [...above, head, stock],
      'Mutual Funds': [...above, head, fund],
    });
    expect(brief(outcome)).toEqual([['INE009A01021', 25, 35000], ['INF879O01027', 100.123, 6007.38]]);
    expect(holdings(outcome).rows[1].name).toBe('PARAG PARIKH FLEXI CAP FUND - DIRECT PLAN');
    expect(holdings(outcome).rows[1].where).toBe('Mutual Funds, row 5');
    expect(holdings(outcome).notes).toEqual(['Pledged shares were added to 1 holding.']);
  });

  it('reads Groww stocks under their summary, without the total', async () => {
    const outcome = await book({
      Sheet1: [
        ['Name', 'Test Person'], ['Unique Client Code', '0000000000'], [], ['Holdings statement for stocks as on 24-12-2026'], [],
        ['Summary'], ['Invested Value', 'Closing Value', 'Unrealised P&L'], [100, 120, 20], [],
        ['Stock Name', 'ISIN', 'Quantity', 'Average buy price', 'Buy value', 'Closing price', 'Closing value', 'Unrealised P&L'],
        ['ITC LTD', 'INE154A01025', 50, 400, 20000, 410, 20500, 500],
        ['Total', null, 50, null, 20000, null, 20500, 500],
      ],
    });
    expect(brief(outcome)).toEqual([['INE154A01025', 50, 20000]]);
  });

  it('reads a Groww-style workbook with stocks and an ETF without leaking holder details or the file name', async () => {
    const wb = utils.book_new();
    const rows: Cell[][] = [
      ['Name', 'Test Person'],
      ['Unique Client Code', '1234567890'],
      [],
      ['Holdings statement for stocks as on 26-12-2026'],
      [],
      ['Summary'],
      ['Invested Value', 100000],
      ['Closing Value', 112500],
      ['Unrealised P&L', 12500],
      [],
      ['Stock Name', 'ISIN', 'Quantity', 'Average buy price', 'Buy value', 'Closing price', 'Closing value', 'Unrealised P&L'],
      ['RELIANCE INDUSTRIES LTD', 'INE002A01018', 10, 1200, 12000, 1300, 13000, 1000],
      ['INFOSYS LTD', 'INE009A01021', 20, 1400, 28000, 1500, 30000, 2000],
      ['NIPPON INDIA ETF NIFTY BEES', 'INF204KB14I2', 200, 300, 60000, 347.5, 69500, 9500],
      ['Total', null, 230, null, 100000, null, 112500, 12500],
    ];
    utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), 'Holdings');
    const bytes = write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const filename = 'Test_Person_1234567890_holdings.xlsx';
    const outcome = await readFile({ name: filename, bytes });
    expect(brief(outcome)).toEqual([
      ['INE002A01018', 10, 12000],
      ['INE009A01021', 20, 28000],
      ['INF204KB14I2', 200, 60000],
    ]);
    const serialised = JSON.stringify(outcome);
    expect(serialised).not.toContain('Test Person');
    expect(serialised).not.toContain('1234567890');
    expect(serialised).not.toContain(filename);
  });

  it('skips labelled identity and footer lines while keeping real holdings like PAN India Corp', async () => {
    const twoCol = await text(
      [
        'Stock Name,ISIN',
        'RELIANCE INDUSTRIES,INE002A01018',
        'Client ID: AB1234,',
        'Holder: Test Person,',
        'Address: 1 Test Lane,',
        'Name: Test Person,',
      ].join('\n'),
    );
    expect(brief(twoCol)).toEqual([['INE002A01018', null, null]]);

    const fourCol = await text(
      [
        'Stock Name,ISIN,Exchange,Quantity',
        'PAN India Corp,INE154A01025,NSE,10',
        'Infosys,INE009A01021,ABCDE1234F,5',
        'Bad Demat,IN3012345678,NSE,2',
        'Client ID: AB1234,,,',
        'Holder: Test Person,,,',
        'Address: 1 Test Lane,,,',
      ].join('\n'),
    );
    expect(brief(fourCol)).toEqual([
      ['INE154A01025', 10, null],
      ['INE009A01021', 5, null],
      ['IN3012345678', 2, null],
    ]);
  });

  it('skips identity labels across symbol and name columns even with quantity, while keeping real companies starting like labels', async () => {
    const splitLabels = await text(
      [
        'Symbol,Stock Name',
        'TCS,Tata Consultancy Services',
        'PANINDIAC,Pan India Corporation Ltd',
        'HOLDERTECH,Holder Technologies Ltd',
        'ADDRINFO,Address Infotech Ltd',
        'MOBTEL,Mobile Telecommunications Ltd',
        'ACCFIN,Account Capital Finance Ltd',
        'UCC,AZ394821',
        'HOLDER,Astra Canarini',
        'CLIENTID,AB1234',
        'DPID,IN302456',
        'BOID,12345678',
      ].join('\n'),
    );
    expect(brief(splitLabels)).toEqual([
      ['TCS', null, null],
      ['PANINDIAC', null, null],
      ['HOLDERTECH', null, null],
      ['ADDRINFO', null, null],
      ['MOBTEL', null, null],
      ['ACCFIN', null, null],
    ]);

    const nameFirstNoQty = await text(
      [
        'Stock Name,Symbol',
        'Pan India Corporation Ltd,PANINDIAC',
        'Tata Consultancy Services,TCS',
      ].join('\n'),
    );
    expect(brief(nameFirstNoQty)).toEqual([
      ['PANINDIAC', null, null],
      ['TCS', null, null],
    ]);

    const withQty = await text(
      [
        'Stock Name,Quantity',
        'Tata Consultancy Services,4',
        'Holder - Astra Canarini,7',
        'Demat ID: AB1234,10',
        'PAN ABCDE1234F,2',
        'Aadhaar: 1234 5678 9012,1',
      ].join('\n'),
    );
    expect(brief(withQty)).toEqual([['Tata Consultancy Services', 4, null]]);
  });

  it('reads Groww funds by name, keeping a folio out of the result', async () => {
    const outcome = await book({
      Holdings: [
        ['Scheme Name', 'AMC', 'Category', 'Sub-category', 'Folio No.', 'Source', 'Units', 'Invested Value', 'Current Value', 'Returns', 'XIRR'],
        ['Axis Bluechip Fund Direct Growth', 'Axis', 'Equity', 'Large Cap', '9999999', 'Groww', '120.55', '5,000', '6,100', '1,100', '12%'],
      ],
    });
    const [row] = holdings(outcome).rows;
    expect(row).toMatchObject({ name: 'Axis Bluechip Fund Direct Growth', quantity: 120.55, cost: 5000, isin: '', symbol: '' });
    expect(JSON.stringify(row)).not.toContain('9999999');
  });

  it('reads an old .xls workbook and an HTML table saved as .xls', async () => {
    const rows: Cell[][] = [['Trading Symbol', 'Qty', 'Avg Price'], ['TCS', 4, 3000]];
    expect(brief(await book({ S: rows }, 'biff8'))).toEqual([['TCS', 4, 12000]]);
    expect(brief(await text('<html><body><table><tr><th>Scrip Name</th><th>ISIN</th><th>Holding Qty</th></tr><tr><td>Tata Steel</td><td>INE081A01020</td><td>1,100</td></tr></table></body></html>'))).toEqual([['INE081A01020', 1100, null]]);
  });

  it('leaves out rows with nothing held, and treats a zero cost as not known', async () => {
    const outcome = await text('Symbol,Quantity,Average Price\nTCS,0,3000\nWIPRO,-5,200\nITC,10,0\n');
    expect(brief(outcome)).toEqual([['ITC', 10, null]]);
    expect(holdings(outcome).notes).toEqual(['2 rows with nothing held were left out.']);
  });

  it('says when a file only has the quantity free to sell', async () => {
    const outcome = await text('ISIN,Free Qty\nINE154A01025,10\n');
    expect(holdings(outcome).notes[0]).toMatch(/free to sell/);
  });

  it('reads two tables on one sheet', async () => {
    const outcome = await text('Stock Name,Quantity\nITC Ltd,5\n\nScheme Name,Units,Invested Amount\nHDFC Flexi Cap,2.5,100\n');
    expect(brief(outcome)).toEqual([['ITC Ltd', 5, null], ['HDFC Flexi Cap', 2.5, 100]]);
  });

  it('reads a plain list to track, with or without a heading', async () => {
    expect(brief(await text('RELIANCE\nTCS\nINE154A01025\n'))).toEqual([['RELIANCE', null, null], ['TCS', null, null], ['INE154A01025', null, null]]);
    expect(brief(await text('Symbol\nM&M\n'))).toEqual([['M&M', null, null]]);
    expect(brief(await text('Symbol,Company Name\nTCS,Tata Consultancy\n'))).toEqual([['TCS', null, null]]);
  });

  it('refuses a trade book, prose, junk and too many rows', async () => {
    expect(await text('symbol,isin,trade_date,trade_type,quantity,price,order_id\nTCS,INE467B01029,2026-01-01,buy,1,3000,1\n')).toEqual({ status: 'problem', problem: 'transactions' });
    expect(await text('Dear sir,\nhello there, how are you\n')).toEqual({ status: 'problem', problem: 'no_table' });
    expect(await readFile({ name: 'x.xlsx', bytes: bufferOf(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])) })).toEqual({ status: 'problem', problem: 'broken' });
    const many = Array.from({ length: 501 }, (_, i) => `S${i},1`).join('\n');
    expect(await text(`Symbol,Qty\n${many}`)).toEqual({ status: 'problem', problem: 'too_many_rows' });
  });
});

describe('PDF statements', () => {
  it('asks for the password, says when it is wrong, then reads the closing balances', async () => {
    expect(await pdf(fundStatement)).toEqual({ status: 'password', wrong: false });
    expect(await pdf(fundStatement, 'nope')).toEqual({ status: 'password', wrong: true });
    const outcome = await pdf(fundStatement, 'TEST1234');
    expect(brief(outcome)).toEqual([['INF879O01027', 1180.622, 70250.5], ['INF179K01UT0', 45.5, 80000]]);
    expect(holdings(outcome).rows[0].name).toBe('Parag Parikh Flexi Cap Fund - Direct Plan Growth');
    expect(holdings(outcome).notes.join(' ')).toMatch(/1 fund in the statement had no clear ISIN.*1 row with nothing held/);
    expect(JSON.stringify(outcome)).not.toMatch(/11111111|TEST PERSON/);
  });

  it('reads a demat statement with two-line headings and wrapped names over two pages', async () => {
    const outcome = await pdf(dematStatement);
    expect(brief(outcome)).toEqual([['INE002A01018', 1250, null], ['INE009A01021', 30, null], ['INF204KB14I2', 200, null]]);
    expect(holdings(outcome).rows[2].where).toBe('Page 2');
  });

  it('reads a broker table with right-aligned figures, without its total', async () => {
    expect(brief(await pdf(brokerTable))).toEqual([
      ['Tata Consultancy Services Ltd', 12, 41403],
      ['ITC Ltd', 500, 205000],
    ]);
  });

  it('says when a PDF is a scan or has no holdings', async () => {
    expect(await pdf(noText)).toEqual({ status: 'problem', problem: 'no_text' });
    expect(await pdf(letter)).toEqual({ status: 'problem', problem: 'no_table' });
  });
});

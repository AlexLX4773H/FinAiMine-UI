// What reading a broker's file gives. The file itself never leaves the browser: only these fields are sent to be matched.

export interface FileRow {
  /** 1-based and unique in the result. */
  row: number;
  /** Where the row was read, to find it again: "Equity, row 12" or "Page 2". */
  where: string;
  isin: string;
  symbol: string;
  exchange: string;
  schemeCode: string;
  name: string;
  quantity: number | null;
  /** Everything paid for the holding, in rupees. Null when the file doesn't say. */
  cost: number | null;
}

export interface FileHoldings {
  rows: FileRow[];
  /** What the person should know about how the file was read. */
  notes: string[];
}

export type FileProblem =
  | 'type'
  | 'too_large'
  | 'broken'
  | 'workbook_password'
  | 'no_text'
  | 'too_long'
  | 'transactions'
  | 'no_table'
  | 'too_many_rows'
  | 'timeout';

export type ReadOutcome =
  | { status: 'ok'; holdings: FileHoldings }
  | { status: 'password'; wrong: boolean }
  | { status: 'problem'; problem: FileProblem };

export interface ReadRequest {
  name: string;
  bytes: ArrayBuffer;
  password?: string;
}

/** A cell as a spreadsheet gives it (a number stays a number) or as text. */
export type Cell = string | number | null;

/** One sheet, or one page of a PDF laid out in columns. */
export interface Grid {
  name: string;
  rows: Cell[][];
  /** The place each row came from, by index. */
  where: (index: number) => string;
}

export class ReadProblem extends Error {
  readonly problem: FileProblem;

  constructor(problem: FileProblem) {
    super(problem);
    this.name = 'ReadProblem';
    this.problem = problem;
  }
}

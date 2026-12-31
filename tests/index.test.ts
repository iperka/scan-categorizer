import * as ts from 'typescript';
import * as categorizer from '../src/categorizer';
import * as helpers from '../src/helpers';
import * as query from '../src/query';
import {installAppsScript, SOURCE_ID} from './mocks/apps-script';

/**
 * Loads the functions that users of the library can call. The file has no
 * exports, because Apps Script makes top-level functions public.
 */
const loadLibrary = (): any => {
  const source = ts.sys.readFile('src/index.ts')!;
  const names = source
    .match(/^function \w+/gm)!
    .map((line) => line.replace('function ', ''));
  const {outputText} = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
    },
  });
  const modules: {[path: string]: any} = {
    './categorizer': categorizer,
    './helpers': helpers,
    './query': query,
  };
  return new Function(
    'require',
    'exports',
    `${outputText}\nreturn {${names.join(', ')}};`,
  )((path: string) => modules[path], {});
};

describe('public functions', () => {
  const sc = loadLibrary();

  it('should offer every documented function', () => {
    expect(Object.keys(sc).sort()).toEqual([
      'and',
      'categorize',
      'extractDateFromFileName',
      'formatDate',
      'isValidPath',
      'isValidPdfFileName',
      'or',
      'sanitizeFileName',
    ]);
  });

  it('should pass values on to the helpers', () => {
    const date = new Date(2022, 2, 15);
    expect(sc.isValidPath('Invoices/$y')).toBe(true);
    expect(sc.isValidPath('a')).toBe(false);
    expect(sc.isValidPdfFileName('scan.PDF')).toBe(true);
    expect(sc.sanitizeFileName('a:b')).toBe('a_b.pdf');
    expect(sc.formatDate(date)).toBe('2022-03-15');
    expect(sc.formatDate()).toBe(helpers.Helpers.formatDate(new Date()));
    expect(sc.extractDateFromFileName('2022-03-15.pdf')).toEqual(date);
  });

  it('should categorize files', () => {
    const drive = installAppsScript([
      {name: '2022-03-15.pdf', text: 'an invoice'},
    ]);
    sc.categorize(
      [
        {
          name: 'Invoices',
          conditions: [sc.and('invoice'), sc.or('an', 'the')],
          path: 'Invoices/$y',
        },
      ],
      [SOURCE_ID],
    );
    expect(drive.actions).toContain('move 2022-03-15.pdf to /Invoices/2022/');
    expect(drive.languages).toEqual(['en']);
  });

  it('should use the given language', () => {
    const drive = installAppsScript([
      {name: '2022-03-15.pdf', text: 'eine Rechnung'},
    ]);
    sc.categorize(
      [{name: 'Bills', conditions: [sc.or('rechnung')], path: 'Bills'}],
      [SOURCE_ID],
      {language: 'de'},
    );
    expect(drive.languages).toEqual(['de']);
  });

  it('should reject missing categories and sources', () => {
    expect(() => sc.categorize([], [SOURCE_ID])).toThrow('Categories');
    expect(() => sc.categorize([{}], undefined)).toThrow('Source');
    expect(() => sc.categorize([{}], [])).toThrow('Source');
  });
});

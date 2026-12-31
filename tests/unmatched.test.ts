import {ScanCategorizer} from '../src/categorizer';
import {Query} from '../src/query';
import {
  createStore,
  FakeFile,
  installAppsScript,
  SOURCE_ID,
} from './mocks/apps-script';

const invoices: Query.Category = {
  name: 'Invoices',
  conditions: [Query.or('invoice')],
  path: 'Invoices/$y',
};
const letter: FakeFile = {name: 'letter.pdf', text: 'a letter'};

describe('rememberUnmatched', () => {
  const run = (
    files: FakeFile[],
    store: any,
    category: Query.Category = invoices,
    language?: string,
  ) => {
    const drive = installAppsScript(files);
    ScanCategorizer.run([category], [SOURCE_ID], {
      rememberUnmatched: store,
      language,
    });
    return drive;
  };

  it('should scan unmatched files every time without a store', () => {
    expect(run([letter], undefined).scanned).toEqual(['letter.pdf']);
    expect(run([letter], undefined).scanned).toEqual(['letter.pdf']);
  });

  it('should skip an unchanged file that matched no category', () => {
    const store = createStore();
    expect(run([letter], store).scanned).toEqual(['letter.pdf']);
    for (let i = 0; i < 2; i++) {
      const drive = run([letter], store);
      expect(drive.scanned).toEqual([]);
      expect(drive.logs).toContain(
        'Skipped letter.pdf, it matched no category before.',
      );
    }
  });

  const changes: [string, FakeFile, Query.Category, string?][] = [
    ['the file', {...letter, updated: new Date(2023, 0, 1)}, invoices],
    [
      'a condition',
      letter,
      {...invoices, conditions: [Query.or('invoice', 'bill')]},
    ],
    [
      'text to a pattern',
      letter,
      {...invoices, conditions: [Query.or(/invoice/)]},
    ],
    ['the language', letter, invoices, 'de'],
  ];
  changes.forEach(([label, file, category, language]) => {
    it(`should scan the file again after changing ${label}`, () => {
      const store = createStore();
      run([letter], store);
      expect(run([file], store, category, language).scanned).toEqual([
        'letter.pdf',
      ]);
      expect(run([file], store, category, language).scanned).toEqual([]);
    });
  });

  it('should not scan again when only the path changes', () => {
    const store = createStore();
    run([letter], store);
    expect(run([letter], store, {...invoices, path: 'Bills'}).scanned).toEqual(
      [],
    );
  });

  it('should forget files that match or are gone', () => {
    const store = createStore();
    run([letter], store);
    run([letter], store, {...invoices, conditions: [Query.or('letter')]});
    expect(store.values).toEqual({});

    run([letter], store);
    run([], store);
    expect(store.values).toEqual({});
  });

  it('should keep values that belong to something else', () => {
    const values = {
      other: 'value',
      'scan-categorizer:file-9': 'other-folder|1|hash',
    };
    const store = createStore({...values});
    run([], store);
    expect(store.values).toEqual(values);
  });

  it('should not remember files that failed', () => {
    const store = createStore();
    expect(() => run([{...letter, error: 'Failed'}], store)).toThrow('Failed');
    expect(store.values).toEqual({});
  });

  it('should categorize files when the store fails', () => {
    const fail = () => {
      throw new Error('Quota exceeded');
    };
    const store = {
      getProperties: fail,
      setProperty: fail,
      deleteProperty: fail,
    };
    const drive = run(
      [letter, {name: '2022-03-15.pdf', text: 'invoice'}],
      store,
    );
    expect(drive.actions).toContain('move 2022-03-15.pdf to /Invoices/2022/');
    expect(drive.logs).toContain(
      'Could not use the store for unmatched files: Error: Quota exceeded',
    );
  });
});
